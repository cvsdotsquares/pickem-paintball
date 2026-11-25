import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminUnavailable, callerUid, forbidden, unauthorized } from '@/src/lib/firebaseAdmin';
import { isLeagueAdmin } from '@/src/lib/leagueView';

// Allowed values for the settings the site edits (league-types.ts League['settings']).
const ALLOWED: Record<string, (v: unknown) => boolean> = {
  visibility: (v) => v === 'public' || v === 'hidden',
  access: (v) => v === 'open' || v === 'private',
  seasonSpecific: (v) => typeof v === 'boolean',
  resetFrequency: (v) => v === 'never' || v === 'event' || v === 'season',
};

// League admins only. Known keys are validated and merged over the stored settings;
// unknown keys are ignored.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ leagueId: string }> }) {
  try {
    const db = adminDb();
    if (!db) return adminUnavailable();
    const uid = await callerUid(request);
    if (!uid) return unauthorized();

    const { settings } = await request.json();
    const { leagueId } = await params;

    if (!settings || typeof settings !== 'object') {
      return NextResponse.json({ error: 'Settings are required' }, { status: 400 });
    }

    const leagueRef = db.collection('leagues').doc(leagueId);
    const leagueSnap = await leagueRef.get();
    if (!leagueSnap.exists) {
      return NextResponse.json({ error: 'League not found' }, { status: 404 });
    }
    const leagueData = leagueSnap.data()!;
    if (!isLeagueAdmin(leagueData, uid)) return forbidden();

    const next: Record<string, unknown> = { ...(leagueData.settings || {}) };
    for (const [key, valid] of Object.entries(ALLOWED)) {
      if (settings[key] === undefined) continue;
      if (!valid(settings[key])) {
        return NextResponse.json({ error: `Invalid ${key}` }, { status: 400 });
      }
      next[key] = settings[key];
    }

    await leagueRef.update({ settings: next });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error updating league settings:', error);
    return NextResponse.json({ error: 'Failed to update settings' }, { status: 500 });
  }
}
