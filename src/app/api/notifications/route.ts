import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminUnavailable, callerUid, forbidden, unauthorized } from '@/src/lib/firebaseAdmin';
import { isLeagueAdmin } from '@/src/lib/leagueView';
import { createLeagueNotification } from '@/src/lib/leagueNotifications';

// The notifications the browser sends, and who may send each (the sender is always the
// signed-in caller; `userId` in the body is the recipient):
//   league_invite   — sender is an admin of the league            (LeagueAdminModal invite)
//   league_approved — sender is an admin, recipient is now a member (after approving a request)
//   league_request  — sender has a pending request to the league, recipient is one of its
//                     admins (LeagueBrowser, after /request)
// Every other type is written by the server itself (leagueNotifications.ts / Cloud Functions).
const MAX_MESSAGE = 500;

export async function POST(request: NextRequest) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const senderId = await callerUid(request);
    if (!senderId) return unauthorized();

    const body = await request.json();
    const { userId, type, leagueId, fromUserName, message } = body;

    if (!userId || !type || !leagueId || !message ||
        typeof userId !== 'string' || typeof leagueId !== 'string' || typeof message !== 'string') {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (!['league_invite', 'league_approved', 'league_request'].includes(type)) {
      return NextResponse.json({ error: 'Unsupported notification type' }, { status: 400 });
    }

    const leagueDoc = await db.collection('leagues').doc(leagueId).get();
    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }
    const league = leagueDoc.data()!;
    const members: string[] = league.members || [];
    const pending: string[] = league.pendingRequests || [];

    const allowed =
      type === 'league_invite' ? isLeagueAdmin(league, senderId) :
      type === 'league_approved' ? isLeagueAdmin(league, senderId) && members.includes(userId) :
      /* league_request */ pending.includes(senderId) && isLeagueAdmin(league, userId);
    if (!allowed) return forbidden();

    const notification = await createLeagueNotification(db, {
      userId,
      type,
      leagueId,
      leagueName: league.name ?? body.leagueName ?? null,
      fromUser: senderId,
      fromUserName: typeof fromUserName === 'string' ? fromUserName : null,
      message: message.slice(0, MAX_MESSAGE),
      requestUserId: type === 'league_request' ? senderId : null,
    });

    return NextResponse.json(notification);
  } catch (error) {
    console.error('Error creating notification:', error);
    return NextResponse.json({ error: 'Failed to create notification' }, { status: 500 });
  }
}
