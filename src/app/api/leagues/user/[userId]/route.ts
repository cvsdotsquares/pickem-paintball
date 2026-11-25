import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminUnavailable, callerUid, forbidden, unauthorized } from '@/src/lib/firebaseAdmin';
import { leagueForCaller } from '@/src/lib/leagueView';

// Only the user themselves may list their leagues.
export async function GET(request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const uid = await callerUid(request);
    if (!uid) return unauthorized();

    const { userId } = await params;
    if (userId !== uid) return forbidden();

    const querySnapshot = await db.collection('leagues').where('members', 'array-contains', userId).get();

    const leagues = querySnapshot.docs.map(doc => leagueForCaller(doc.id, doc.data(), uid));

    return NextResponse.json({ leagues });
  } catch (error) {
    console.error('Error fetching user leagues:', error);
    return NextResponse.json({ error: 'Failed to fetch leagues' }, { status: 500 });
  }
}
