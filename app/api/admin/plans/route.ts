import { adminAuth, adminDb } from "@/lib/firebase-admin";

const ADMIN_EMAIL = "mbachristian58@gmail.com";

async function verifyAdmin(request: Request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;

  try {
    const token = authHeader.split("Bearer ")[1];
    const decoded = await adminAuth.verifyIdToken(token);

    if (decoded.email === ADMIN_EMAIL) return decoded;

    const adminDoc = await adminDb.collection("admins").doc(decoded.email!).get();
    return adminDoc.exists ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/admin/plans
 *
 * Create a new plan.
 * Body: { name, startDate, endDate, totalSeats, priceUSD? }
 */
export async function POST(request: Request) {
  const admin = await verifyAdmin(request);
  if (!admin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { name, startDate, endDate, totalSeats, priceUSD } = body;

    if (!name || !startDate || !endDate || !totalSeats) {
      return Response.json(
        { error: "Missing required fields: name, startDate, endDate, totalSeats" },
        { status: 400 }
      );
    }

    // Normalize dates: ensure ISO format
    const normalizedStartDate = startDate.includes('T')
      ? startDate
      : new Date(startDate + 'T00:00:00').toISOString();
    
    const normalizedEndDate = endDate.includes('T')
      ? endDate
      : new Date(endDate + 'T23:59:59').toISOString();

    const now = new Date();
    const start = new Date(normalizedStartDate);
    const end = new Date(normalizedEndDate);

    let status: "active" | "expired" | "upcoming" = "upcoming";
    if (now >= start && now <= end) status = "active";
    else if (now > end) status = "expired";

    const planRef = adminDb.collection("plans").doc();
    const planData = {
      id: planRef.id,
      name,
      startDate: normalizedStartDate,
      endDate: normalizedEndDate,
      totalSeats: Number(totalSeats),
      occupiedSeats: 0,
      priceUSD: priceUSD ? Number(priceUSD) : 0,
      status,
      createdAt: now.toISOString(),
    };

    await planRef.set(planData);

    return Response.json({ success: true, plan: planData }, { status: 201 });
  } catch (error) {
    console.error("[Admin Plans] Error creating plan:", error);
    const errorMessage = error instanceof Error ? error.message : "Internal server error";
    return Response.json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? String(error) : undefined 
    }, { status: 500 });
  }
}

/**
 * PUT /api/admin/plans
 *
 * Update an existing plan.
 * Body: { id, ...fieldsToUpdate }
 */
export async function PUT(request: Request) {
  // Always ensure we return valid JSON, even on catastrophic errors
  try {
    const admin = await verifyAdmin(request);
    if (!admin) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body;
    try {
      body = await request.json();
      console.log('[Admin Plans] PUT request body:', JSON.stringify(body, null, 2));
    } catch (parseError) {
      console.error('[Admin Plans] Failed to parse request body:', parseError);
      return Response.json({ error: "Invalid JSON in request body" }, { status: 400 });
    }

    const { id, ...updates } = body;

    if (!id) {
      return Response.json({ error: "Missing plan id" }, { status: 400 });
    }

    console.log('[Admin Plans] Fetching plan:', id);
    const planRef = adminDb.collection("plans").doc(id);
    const planSnap = await planRef.get();

    if (!planSnap.exists) {
      console.error('[Admin Plans] Plan not found:', id);
      return Response.json({ error: "Plan not found" }, { status: 404 });
    }

    console.log('[Admin Plans] Current plan data:', planSnap.data());

    // Normalize dates: ensure ISO format (YYYY-MM-DD becomes full ISO with time)
    if (updates.startDate) {
      try {
        // If date is in YYYY-MM-DD format, convert to full ISO
        const startDate = updates.startDate.includes('T') 
          ? updates.startDate 
          : new Date(updates.startDate + 'T00:00:00Z').toISOString();
        updates.startDate = startDate;
        console.log('[Admin Plans] Normalized startDate:', updates.startDate);
      } catch (err) {
        console.error('[Admin Plans] Error parsing startDate:', updates.startDate, err);
        return Response.json({ error: 'Invalid start date format' }, { status: 400 });
      }
    }

    if (updates.endDate) {
      try {
        // If date is in YYYY-MM-DD format, convert to full ISO
        const endDate = updates.endDate.includes('T')
          ? updates.endDate
          : new Date(updates.endDate + 'T23:59:59Z').toISOString();
        updates.endDate = endDate;
        console.log('[Admin Plans] Normalized endDate:', updates.endDate);
      } catch (err) {
        console.error('[Admin Plans] Error parsing endDate:', updates.endDate, err);
        return Response.json({ error: 'Invalid end date format' }, { status: 400 });
      }
    }

    // Recalculate status if dates changed
    if (updates.startDate || updates.endDate) {
      const existing = planSnap.data()!;
      const start = new Date(updates.startDate || existing.startDate);
      const end = new Date(updates.endDate || existing.endDate);
      const now = new Date();

      if (now >= start && now <= end) updates.status = "active";
      else if (now > end) updates.status = "expired";
      else updates.status = "upcoming";
    }

    if (updates.totalSeats) {
      updates.totalSeats = Number(updates.totalSeats);
    }

    updates.updatedAt = new Date().toISOString();
    
    console.log('[Admin Plans] Final updates to apply:', JSON.stringify(updates, null, 2));
    
    await planRef.update(updates);

    const updated = await planRef.get();
    console.log('[Admin Plans] Update successful, returning:', updated.data());
    return Response.json({
      success: true,
      plan: { id: updated.id, ...updated.data() },
    });
  } catch (error) {
    // Final catch-all to ensure we ALWAYS return JSON
    console.error("[Admin Plans] Catastrophic error updating plan:", error);
    const errorMessage = error instanceof Error ? error.message : "Internal server error";
    const errorStack = error instanceof Error ? error.stack : undefined;
    
    return Response.json({ 
      error: errorMessage,
      stack: process.env.NODE_ENV === 'development' ? errorStack : undefined,
      type: error?.constructor?.name || 'UnknownError'
    }, { status: 500 });
  }
}
