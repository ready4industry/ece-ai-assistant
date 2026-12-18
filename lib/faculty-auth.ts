// /lib/faculty-auth.ts — Shared server-side faculty authorization guard
import { NextResponse } from 'next/server';
import { verifyToken } from './firebase-admin';
import { supabase } from './supabase';

export type FacultyAuthResult =
  | { ok: true; uid: string; dbUserId: string }
  | { ok: false; response: NextResponse };

/** Verify Firebase token and ensure the authenticated user has role === 'faculty'. */
export async function requireFaculty(req: Request): Promise<FacultyAuthResult> {
  let uid: string;
  try {
    const decoded = await verifyToken(req);
    uid = decoded.uid;
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  const { data: dbUser } = await supabase
    .from('users')
    .select('id, role')
    .eq('firebase_uid', uid)
    .single();

  if (!dbUser || dbUser.role !== 'faculty') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden — faculty only' }, { status: 403 }),
    };
  }

  return { ok: true, uid, dbUserId: dbUser.id };
}
