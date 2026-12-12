import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function generateId(len = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Supabase environment variables are not configured' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const url = new URL(req.url);

  if (req.method === 'GET') {
    const id = url.searchParams.get('id')?.trim();
    if (!id) return json({ error: 'Missing ?id parameter' }, 400);

    const { data, error } = await supabase
      .from('cards')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) return json({ error: error.message }, 500);
    if (!data) return json({ error: 'Card not found' }, 404);
    return json({ card: data });
  }

  if (req.method === 'POST') {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return json({ error: 'Invalid JSON body' }, 400);
    }

    const id = generateId(10);
    const payload = {
      id,
      recipient: String(body.recipient || '').trim().slice(0, 60),
      sender: String(body.sender || '').trim().slice(0, 60),
      game: body.game === 'catch' ? 'catch' : 'scratch',
      theme: body.theme === 'midnight' ? 'midnight' : 'rose',
      default_view:
        body.defaultView === 'mobile' || body.defaultView === 'desktop' ? body.defaultView : 'auto',
      title: String(body.title || '').trim().slice(0, 120),
      caption: String(body.caption || '').trim().slice(0, 100),
      secret: String(body.secret || '').trim().slice(0, 400),
      letter: String(body.letter || '').trim().slice(0, 2500),
      photo_url: body.photoUrl ? String(body.photoUrl).slice(0, 500) : null,
    };

    if (!payload.recipient || !payload.sender || !payload.title) {
      return json({ error: 'recipient, sender, and title are required' }, 400);
    }

    const { data, error } = await supabase.from('cards').insert(payload).select().single();
    if (error) return json({ error: error.message }, 400);
    return json({ card: data }, 201);
  }

  if (req.method === 'PATCH') {
    const body = await req.json().catch(() => null);
    const id = String(body?.id || '').trim();
    const action = String(body?.action || '').trim();
    if (!id) return json({ error: 'Missing card id' }, 400);

    if (action === 'react') {
      const { data, error } = await supabase.rpc('increment_card_reaction', { p_id: id });
      if (error) return json({ error: error.message }, 500);
      return json({ reactions_count: data });
    }

    if (action === 'open') {
      const { data, error } = await supabase.rpc('mark_card_opened', { p_id: id });
      if (error) return json({ error: error.message }, 500);
      return json({ opened_at: data });
    }

    return json({ error: 'Unsupported action' }, 400);
  }

  return json({ error: 'Method not allowed' }, 405);
});
