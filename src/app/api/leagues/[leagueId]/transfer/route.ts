import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';
import { isLeagueAdmin } from '@/src/lib/leagueView';

// League admins only. The admin handing over is always the signed-in caller
// (any fromUserId in the body is ignored); toUserId names the member receiving admin.
export async function POST(request: NextRequest, { params }: { params: Promise<{ leagueId: string }> }) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const fromUserId = await callerUid(request);
    if (!fromUserId) return unauthorized();

    const { leagueId } = await params;
    const { toUserId, removeOldAdmin } = await request.json();

    if (!toUserId) {
      return NextResponse.json({ error: 'Missing userId' }, { status: 400 });
    }

    const leagueRef = db.collection('leagues').doc(leagueId);
    const leagueDoc = await leagueRef.get();

    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }

    const leagueData = leagueDoc.data()!;

    // Verify fromUser is admin
    if (!isLeagueAdmin(leagueData, fromUserId)) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    // Verify toUser is member
    if (!leagueData.members?.includes(toUserId)) {
      return NextResponse.json({ error: 'Target user is not a member' }, { status: 400 });
    }

    // Build new admins array
    let newAdmins: string[] = [...leagueData.admins];
    if (!newAdmins.includes(toUserId)) {
      newAdmins.push(toUserId);
    }
    if (removeOldAdmin) {
      newAdmins = newAdmins.filter(id => id !== fromUserId);
    }

    await leagueRef.update({ admins: newAdmins });

    // Update user documents
    await db.collection('users').doc(toUserId).update({
      adminLeagues: FieldValue.arrayUnion(leagueId)
    });

    if (removeOldAdmin) {
      await db.collection('users').doc(fromUserId).update({
        adminLeagues: FieldValue.arrayRemove(leagueId)
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error transferring admin:', error);
    return NextResponse.json({ error: 'Failed to transfer admin' }, { status: 500 });
  }
}
