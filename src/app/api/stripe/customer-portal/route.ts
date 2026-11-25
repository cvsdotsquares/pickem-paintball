import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2026-02-25.clover'
});

export async function POST(request: NextRequest) {
  try {
    // The signed-in caller only; any userId in the body is ignored (SECURITY_HARDENING.md §1b).
    const db = adminDb();
    if (!db) return adminUnavailable();
    const userId = await callerUid(request);
    if (!userId) return unauthorized();

    const userDoc = await db.collection('users').doc(userId).get();

    if (!userDoc.exists) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const userData = userDoc.data() ?? {};
    const customerId = userData.stripeCustomerId;

    if (!customerId) {
      return NextResponse.json({ error: 'No customer ID found' }, { status: 400 });
    }

    // Get the base URL from request headers
    const host = request.headers.get('host');
    const protocol = request.headers.get('x-forwarded-proto') || 'http';
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_URL || `${protocol}://${host}`;

    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${baseUrl}/dashboard/profile`,
    });

    return NextResponse.json({ url: session.url });
  } catch (error: any) {
    console.error('Error creating portal session:', error);
    return NextResponse.json({
      error: error.message || 'Failed to create portal session'
    }, { status: 500 });
  }
}
