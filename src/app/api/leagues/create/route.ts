import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';
import { containsProfanity, LEAGUE_NAME_PROFANITY_ERROR } from '@/src/lib/profanity';

// The creator is always the signed-in caller (any userId in the body is ignored).
export async function POST(request: NextRequest) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const userId = await callerUid(request);
    if (!userId) return unauthorized();

    const { name, description, settings } = await request.json();

    // Validate input
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return NextResponse.json({ error: 'League name is required' }, { status: 400 });
    }

    if (containsProfanity(name.trim())) {
      return NextResponse.json({ error: LEAGUE_NAME_PROFANITY_ERROR }, { status: 400 });
    }

    // Generate invite code
    const generateInviteCode = () => {
      return Math.random().toString(36).substring(2, 8).toUpperCase();
    };

    // Create league document
    const leagueData = {
      name: name.trim(),
      description: typeof description === 'string' ? description.trim() : '',
      createdBy: userId,
      createdAt: FieldValue.serverTimestamp(),
      settings: {
        visibility: settings?.visibility === 'hidden' ? 'hidden' : 'public',
        access: settings?.access === 'private' ? 'private' : 'open',
        seasonSpecific: settings?.seasonSpecific === true,
        resetFrequency: ['event', 'season'].includes(settings?.resetFrequency) ? settings.resetFrequency : 'never'
      },
      admins: [userId],
      members: [userId],
      memberCount: 1,
      maxMembers: 20,
      pendingRequests: [],
      inviteCode: generateInviteCode(),
      isActive: true
    };

    const leagueRef = await db.collection('leagues').add(leagueData);

    // Update user document
    await db.collection('users').doc(userId).update({
      leagues: FieldValue.arrayUnion(leagueRef.id),
      adminLeagues: FieldValue.arrayUnion(leagueRef.id)
    });

    return NextResponse.json({
      success: true,
      leagueId: leagueRef.id,
      inviteCode: leagueData.inviteCode,
      leagueName: leagueData.name
    });

  } catch (error) {
    console.error('Error creating league:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
