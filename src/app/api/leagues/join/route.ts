import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, type DocumentSnapshot } from 'firebase-admin/firestore';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';

// The joiner is always the signed-in caller (any userId in the body is ignored).
// Join with { inviteCode } (any active league), or with { leagueId } when the league is
// public + open, or the caller holds a league_invite notification for it. The leagueId form
// is what search results and invite notifications use, so neither needs the invite code.
export async function POST(request: NextRequest) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const userId = await callerUid(request);
    if (!userId) return unauthorized();

    const { inviteCode, leagueId } = await request.json();

    let leagueDoc: DocumentSnapshot;
    if (typeof inviteCode === 'string' && inviteCode) {
      // Find league by invite code
      const querySnapshot = await db.collection('leagues')
        .where('inviteCode', '==', inviteCode.toUpperCase())
        .where('isActive', '==', true)
        .get();

      if (querySnapshot.empty) {
        return NextResponse.json({ error: 'Invalid invite code' }, { status: 404 });
      }
      leagueDoc = querySnapshot.docs[0];
    } else if (typeof leagueId === 'string' && leagueId) {
      leagueDoc = await db.collection('leagues').doc(leagueId).get();
      const data = leagueDoc.data();
      if (!leagueDoc.exists || data?.isActive !== true) {
        return NextResponse.json({ error: 'League not found' }, { status: 404 });
      }
      const openToAll = data.settings?.access === 'open' && data.settings?.visibility === 'public';
      if (!openToAll) {
        const invite = await db.collection('notifications')
          .where('userId', '==', userId)
          .where('type', '==', 'league_invite')
          .where('leagueId', '==', leagueId)
          .limit(1)
          .get();
        if (invite.empty) {
          return NextResponse.json({ error: 'An invite code is needed to join this league' }, { status: 403 });
        }
      }
    } else {
      return NextResponse.json({ error: 'Invite code and user ID are required' }, { status: 400 });
    }

    const leagueData = leagueDoc.data()!;

    // Check if user is already a member
    if ((leagueData.members || []).includes(userId)) {
      return NextResponse.json({ error: 'Already a member of this league' }, { status: 400 });
    }

    // Check member limit (dynamic from DB)
    const maxMembers = leagueData.maxMembers || 20;
    if (leagueData.memberCount >= maxMembers) {
      return NextResponse.json({
        error: `League is full (${maxMembers} members max). Contact admin to increase limit.`,
        isFull: true,
        leagueName: leagueData.name,
        maxMembers,
        adminEmail: 'admin@pickempaintball.com'
      }, { status: 400 });
    }

    // Add user to league
    await leagueDoc.ref.update({
      members: FieldValue.arrayUnion(userId),
      memberCount: leagueData.memberCount + 1
    });

    // Update user document
    await db.collection('users').doc(userId).update({
      leagues: FieldValue.arrayUnion(leagueDoc.id)
    });

    return NextResponse.json({
      success: true,
      leagueId: leagueDoc.id,
      leagueName: leagueData.name
    });

  } catch (error) {
    console.error('Error joining league:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
