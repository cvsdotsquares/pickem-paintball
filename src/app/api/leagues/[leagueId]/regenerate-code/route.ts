import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';
import { isLeagueAdmin } from '@/src/lib/leagueView';

// Generate random invite code (matches create route)
const generateInviteCode = () => {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
};

// League admins only; the acting user is the signed-in caller.
export async function POST(request: NextRequest, { params }: { params: Promise<{ leagueId: string }> }) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const userId = await callerUid(request);
    if (!userId) return unauthorized();

    const { leagueId } = await params;

    const leagueRef = db.collection('leagues').doc(leagueId);
    const leagueSnap = await leagueRef.get();

    if (!leagueSnap.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }

    // Only league admins can reset the code
    if (!isLeagueAdmin(leagueSnap.data(), userId)) {
      return NextResponse.json({ error: 'Only league admins can reset the invite code' }, { status: 403 });
    }

    const inviteCode = generateInviteCode();
    await leagueRef.update({ inviteCode });

    return NextResponse.json({ success: true, inviteCode });
  } catch (error) {
    console.error('Error regenerating invite code:', error);
    return NextResponse.json({ error: 'Failed to reset invite code' }, { status: 500 });
  }
}
