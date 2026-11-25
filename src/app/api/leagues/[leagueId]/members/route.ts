import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminUnavailable, callerUid, forbidden, unauthorized } from '@/src/lib/firebaseAdmin';
import { isLeagueAdmin } from '@/src/lib/leagueView';
import { createLeagueNotification } from '@/src/lib/leagueNotifications';

const ACTIONS = ['approve', 'reject', 'remove', 'makeAdmin', 'removeAdmin'];

// Every action here is for league admins only; the acting admin is the signed-in caller.
// `userId` in the body names the TARGET member / requester.
export async function POST(request: NextRequest, { params }: { params: Promise<{ leagueId: string }> }) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const callerId = await callerUid(request);
    if (!callerId) return unauthorized();

    const { action, userId, adminId } = await request.json();
    const { leagueId } = await params;

    if (!ACTIONS.includes(action) || typeof userId !== 'string' || !userId) {
      return NextResponse.json({ error: 'Missing or invalid action or userId' }, { status: 400 });
    }

    const leagueRef = db.collection('leagues').doc(leagueId);
    const leagueDoc = await leagueRef.get();
    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }
    const leagueData = leagueDoc.data()!;
    if (!isLeagueAdmin(leagueData, callerId)) return forbidden();
    const leagueName = leagueData?.name || 'League';
    const members: string[] = leagueData.members || [];

    const userRef = db.collection('users').doc(userId);
    const userDoc = await userRef.get();
    const userName = userDoc.data()?.name || userDoc.data()?.username || 'User';

    const notify = (to: string, type: string, message: string) =>
      createLeagueNotification(db, { userId: to, type, leagueId, leagueName, message, fromUser: callerId });

    if (action === 'approve') {
      if (!(leagueData.pendingRequests || []).includes(userId)) {
        return NextResponse.json({ error: 'No pending request from this user' }, { status: 400 });
      }
      await leagueRef.update({
        members: FieldValue.arrayUnion(userId),
        pendingRequests: FieldValue.arrayRemove(userId),
        memberCount: FieldValue.increment(1)
      });
      await userRef.update({
        leagues: FieldValue.arrayUnion(leagueId),
        leagueRequests: FieldValue.arrayRemove(leagueId)
      });

      // Notify admin who sent the invite (if adminId provided)
      if (adminId && isLeagueAdmin(leagueData, adminId)) {
        await notify(adminId, 'league_request_accepted', `${userName} accepted your invitation to join "${leagueName}"`);
      }
    } else if (action === 'reject') {
      await leagueRef.update({
        pendingRequests: FieldValue.arrayRemove(userId)
      });
      await userRef.update({
        leagueRequests: FieldValue.arrayRemove(leagueId)
      });

      // Notify admin who sent the invite (if adminId provided)
      if (adminId && isLeagueAdmin(leagueData, adminId)) {
        await notify(adminId, 'league_request_declined', `${userName} declined your invitation to join "${leagueName}"`);
      }
    } else if (action === 'remove') {
      if (!members.includes(userId)) {
        return NextResponse.json({ error: 'User is not a member of this league' }, { status: 400 });
      }
      await leagueRef.update({
        members: FieldValue.arrayRemove(userId),
        memberCount: FieldValue.increment(-1)
      });
      await userRef.update({
        leagues: FieldValue.arrayRemove(leagueId)
      });

      // Notify user they were removed
      await notify(userId, 'league_removed', `You have been removed from "${leagueName}"`);
    } else if (action === 'makeAdmin') {
      if (!members.includes(userId)) {
        return NextResponse.json({ error: 'User is not a member of this league' }, { status: 400 });
      }
      await leagueRef.update({
        admins: FieldValue.arrayUnion(userId)
      });
      await userRef.update({
        adminLeagues: FieldValue.arrayUnion(leagueId)
      });

      // Notify user they were made admin
      await notify(userId, 'league_admin_granted', `You have been granted admin access to "${leagueName}"`);
    } else if (action === 'removeAdmin') {
      // Check if this is the last admin
      if (!leagueData?.admins || leagueData.admins.length <= 1) {
        return NextResponse.json({ error: 'Cannot remove the last admin' }, { status: 400 });
      }

      await leagueRef.update({
        admins: FieldValue.arrayRemove(userId)
      });
      await userRef.update({
        adminLeagues: FieldValue.arrayRemove(leagueId)
      });

      // Notify user their admin rights were removed
      await notify(userId, 'league_admin_removed', `Your admin access to "${leagueName}" has been removed`);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error managing league member:', error);
    return NextResponse.json({ error: 'Failed to manage member' }, { status: 500 });
  }
}
