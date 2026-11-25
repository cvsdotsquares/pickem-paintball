import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { adminDb, adminUnavailable, callerUid, unauthorized } from '@/src/lib/firebaseAdmin';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2026-02-25.clover'
});

export async function GET(request: NextRequest) {
  try {
    // The signed-in caller's own invoices only; the customer id comes from their user doc,
    // never from the request (invoice links show name, email and address).
    const db = adminDb();
    if (!db) return adminUnavailable();
    const uid = await callerUid(request);
    if (!uid) return unauthorized();

    const customerId = (await db.collection('users').doc(uid).get()).data()?.stripeCustomerId;
    if (!customerId) {
      return NextResponse.json({ history: [] });
    }

    const invoices = await stripe.invoices.list({
      customer: customerId,
      limit: 10
    });

    const history = invoices.data.map(invoice => ({
      id: invoice.id,
      amount: invoice.amount_paid,
      date: new Date(invoice.created * 1000).toISOString(),
      status: invoice.status,
      invoiceUrl: invoice.hosted_invoice_url
    }));

    return NextResponse.json({ history });
  } catch (error: any) {
    console.error('Error fetching billing history:', error);
    return NextResponse.json({
      error: error.message || 'Failed to fetch billing history'
    }, { status: 500 });
  }
}
