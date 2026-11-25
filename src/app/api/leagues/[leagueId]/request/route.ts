import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';
import { createLeagueNotification } from '@/src/lib/leagueNotifications';

// The requester is always the signed-in caller (any userId in the body is ignored).
export async function POST(request: NextRequest, { params }: { params: Promise<{ leagueId: string }> }) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const userId = await callerUid(request);
    if (!userId) return unauthorized();

    const { leagueId } = await params;

    const leagueRef = db.collection('leagues').doc(leagueId);
    const userRef = db.collection('users').doc(userId);
    const leagueDoc = await leagueRef.get();
    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }
    const leagueData = leagueDoc.data()!;
    if ((leagueData.members || []).includes(userId)) {
      return NextResponse.json({ error: 'Already a member of this league' }, { status: 400 });
    }
    const userDoc = await userRef.get();
    const userName = userDoc.data()?.name || userDoc.data()?.username || 'A user';

    await leagueRef.update({
      pendingRequests: FieldValue.arrayUnion(userId)
    });
    await userRef.update({
      leagueRequests: FieldValue.arrayUnion(leagueId)
    });

    // Notify all admins about the join request
    if (leagueData?.admins) {
      for (const adminId of leagueData.admins) {
        await createLeagueNotification(db, {
          userId: adminId,
          type: 'league_join_request',
          leagueId,
          leagueName: leagueData.name,
          fromUser: userId,
          message: `${userName} wants to join "${leagueData.name}"`
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error requesting to join league:', error);
    return NextResponse.json({ error: 'Failed to request join' }, { status: 500 });
  }
}
