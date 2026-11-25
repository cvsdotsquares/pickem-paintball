import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminUnavailable, callerUid, forbidden, unauthorized } from '@/src/lib/firebaseAdmin';
import { isLeagueAdmin, leagueForCaller } from '@/src/lib/leagueView';
import { containsProfanity, LEAGUE_NAME_PROFANITY_ERROR } from '@/src/lib/profanity';

// GET: anyone (signed in or not); inviteCode / pendingRequests only in full for league admins.
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ leagueId: string }> }
) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const { leagueId } = await context.params;

    if (!leagueId) {
      return NextResponse.json({ error: 'League ID is required' }, { status: 400 });
    }

    const leagueDoc = await db.collection('leagues').doc(leagueId).get();

    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }

    const uid = await callerUid(request);
    return NextResponse.json({ league: leagueForCaller(leagueDoc.id, leagueDoc.data()!, uid) });
  } catch (error) {
    console.error('Error fetching league:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// The only fields the site edits through PATCH (LeagueAdminModal: name/description;
// CreateLeagueModal: icon after upload). Everything else goes through its own route.
const PATCHABLE = ['name', 'description', 'icon'] as const;

// PATCH: league admins only.
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ leagueId: string }> }
) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const uid = await callerUid(request);
    if (!uid) return unauthorized();

    const { leagueId } = await context.params;
    const body = await request.json();

    if (!leagueId) {
      return NextResponse.json({ error: 'League ID is required' }, { status: 400 });
    }

    const leagueRef = db.collection('leagues').doc(leagueId);
    const leagueDoc = await leagueRef.get();
    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }
    if (!isLeagueAdmin(leagueDoc.data(), uid)) return forbidden();

    const update: Record<string, string> = {};
    for (const key of PATCHABLE) {
      if (body?.[key] === undefined) continue;
      if (typeof body[key] !== 'string') {
        return NextResponse.json({ error: `${key} must be a string` }, { status: 400 });
      }
      update[key] = body[key];
    }
    if (update.name !== undefined && !update.name.trim()) {
      return NextResponse.json({ error: 'League name is required' }, { status: 400 });
    }
    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }

    if (typeof update.name === 'string' && containsProfanity(update.name.trim())) {
      return NextResponse.json({ error: LEAGUE_NAME_PROFANITY_ERROR }, { status: 400 });
    }

    await leagueRef.update(update);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error updating league:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE: league admins only (the acting user is the signed-in caller).
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ leagueId: string }> }
) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const userId = await callerUid(request);
    if (!userId) return unauthorized();

    const { leagueId } = await context.params;

    if (!leagueId) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Verify user is admin
    const leagueRef = db.collection('leagues').doc(leagueId);
    const leagueDoc = await leagueRef.get();

    if (!leagueDoc.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }

    const leagueData = leagueDoc.data()!;
    if (!isLeagueAdmin(leagueData, userId)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    // Delete league
    await leagueRef.delete();

    // Remove league from all members' user documents
    for (const memberId of leagueData.members || []) {
      await db.collection('users').doc(memberId).update({
        leagues: FieldValue.arrayRemove(leagueId),
        adminLeagues: FieldValue.arrayRemove(leagueId)
      }).catch(() => {});
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting league:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
