import { createClient } from '@supabase/supabase-js';

// The publishable key is intended for browser use. Never place a service_role/secret key here.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://rufjttbmrrdctwrhwlzc.supabase.co';
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_JKbw7g0q1EKm89HMriDUqw_X9hXeLai';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);