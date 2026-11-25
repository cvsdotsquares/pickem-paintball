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

    const userRef = db.collection('users').doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const userData = userDoc.data() ?? {};
    const subscriptionId = userData.stripeSubscriptionId;

    if (!subscriptionId) {
      return NextResponse.json({ error: 'No active subscription' }, { status: 400 });
    }

    const subscription = await stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: true
    });

    await userRef.update({
      subscriptionCancelAtPeriodEnd: true,
      updatedAt: new Date().toISOString()
    });

    return NextResponse.json({
      success: true,
      cancelAt: subscription.cancel_at
    });
  } catch (error: any) {
    console.error('Error cancelling subscription:', error);
    return NextResponse.json({
      error: error.message || 'Failed to cancel subscription'
    }, { status: 500 });
  }
}
