import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const supabase =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

export function isSupabaseConfigured() {
  return Boolean(supabase);
}

function generateCardId(length = 10) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function extFromMime(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  return 'webp';
}

export async function saveCardToSupabase(data) {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }

  const cardId = generateCardId(10);
  let photoUrl = null;

  if (data.photo && data.photo.startsWith('data:image/')) {
    const blob = dataUrlToBlob(data.photo);
    const ext = extFromMime(blob.type);
    const filePath = `${cardId}-${Date.now()}.${ext}`;
    const { error: uploadErr } = await supabase.storage
      .from('card-photos')
      .upload(filePath, blob, {
        contentType: blob.type || `image/${ext}`,
        cacheControl: '31536000',
        upsert: false,
      });

    if (uploadErr) {
      throw new Error(`Gagal mengunggah foto ke Supabase Storage: ${uploadErr.message}`);
    }

    const { data: pub } = supabase.storage.from('card-photos').getPublicUrl(filePath);
    photoUrl = pub?.publicUrl || null;
  } else if (data.photo && /^https?:\/\//i.test(data.photo)) {
    photoUrl = data.photo;
  }

  const row = {
    id: cardId,
    recipient: String(data.recipient || '').trim().slice(0, 60),
    sender: String(data.sender || '').trim().slice(0, 60),
    game: data.game === 'catch' ? 'catch' : 'scratch',
    theme: data.theme === 'midnight' ? 'midnight' : 'rose',
    default_view:
      data.defaultView === 'mobile' || data.defaultView === 'desktop' ? data.defaultView : 'auto',
    title: String(data.title || '').trim().slice(0, 120),
    caption: String(data.caption || '').trim().slice(0, 100),
    secret: String(data.secret || '').trim().slice(0, 400),
    letter: String(data.letter || '').trim().slice(0, 2500),
    photo_url: photoUrl,
  };

  const { error: insertErr } = await supabase.from('cards').insert(row);
  if (insertErr) {
    throw new Error(`Gagal menyimpan kartu ke database: ${insertErr.message}`);
  }

  return { cardId, photoUrl };
}

export async function fetchCardFromSupabase(cardId, timeoutMs = 12000) {
  if (!supabase) return null;

  const queryPromise = supabase
    .from('cards')
    .select('*')
    .eq('id', cardId)
    .maybeSingle();

  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('Koneksi ke server Supabase timeout. Periksa internet lalu coba lagi.')), timeoutMs);
  });

  const { data, error } = await Promise.race([queryPromise, timeoutPromise]);

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;

  return {
    cardId: data.id,
    recipient: data.recipient,
    sender: data.sender,
    game: data.game === 'catch' ? 'catch' : 'scratch',
    theme: data.theme === 'midnight' ? 'midnight' : 'rose',
    defaultView:
      data.default_view === 'mobile' || data.default_view === 'desktop' ? data.default_view : 'auto',
    title: data.title,
    caption: data.caption,
    secret: data.secret,
    letter: data.letter,
    photo: data.photo_url || '',
    photoId: '',
    reactionsCount: Number(data.reactions_count || 0),
    openedAt: data.opened_at || null,
  };
}

export async function markCardOpenedInSupabase(cardId) {
  if (!supabase || !cardId) return null;
  const { data, error } = await supabase.rpc('mark_card_opened', { p_id: cardId });
  if (error) return null;
  return data;
}

export async function incrementCardReactionInSupabase(cardId) {
  if (!supabase || !cardId) return null;
  const { data, error } = await supabase.rpc('increment_card_reaction', { p_id: cardId });
  if (error) return null;
  return typeof data === 'number' ? data : null;
}
