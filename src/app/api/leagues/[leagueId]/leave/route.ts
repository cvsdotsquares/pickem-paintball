import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';

// The leaver is always the signed-in caller (any userId in the body is ignored).
export async function POST(request: NextRequest, { params }: { params: Promise<{ leagueId: string }> }) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const userId = await callerUid(request);
    if (!userId) return unauthorized();

    const { leagueId } = await params;

    const leagueRef = db.collection('leagues').doc(leagueId);
    const leagueDoc = await leagueRef.get();

    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }

    const leagueData = leagueDoc.data()!;

    if (!(leagueData.members || []).includes(userId)) {
      return NextResponse.json({ error: 'Not a member of this league' }, { status: 400 });
    }

    // Don't allow last admin to leave
    if (leagueData.admins?.includes(userId) && leagueData.admins.length === 1) {
      return NextResponse.json({ error: 'Cannot leave - you are the only admin. Transfer admin rights first.' }, { status: 400 });
    }

    // Remove user from members and admins
    await leagueRef.update({
      members: FieldValue.arrayRemove(userId),
      admins: FieldValue.arrayRemove(userId),
      memberCount: (leagueData.memberCount || 1) - 1
    });

    // Update user's leagues array
    await db.collection('users').doc(userId).update({
      leagues: FieldValue.arrayRemove(leagueId)
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error leaving league:', error);
    return NextResponse.json({ error: 'Failed to leave league' }, { status: 500 });
  }
}
