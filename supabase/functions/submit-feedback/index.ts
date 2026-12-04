import { withSupabase } from 'npm:@supabase/server@^1'

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? ''
const FEEDBACK_TO_EMAIL = Deno.env.get('FEEDBACK_TO_EMAIL') ?? ''
const RESEND_FROM_EMAIL = Deno.env.get('RESEND_FROM_EMAIL') ?? ''

const allowedCategories = new Set(['bug', 'concern', 'suggestion', 'general'])
const allowedImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const MAX_ATTACHMENTS = 2
const MAX_ATTACHMENT_BYTES = 1.5 * 1024 * 1024

type FeedbackAttachment = { filename?: unknown; contentType?: unknown; contentBase64?: unknown }

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function decodeAttachment(value: FeedbackAttachment, index: number) {
  const contentType = typeof value.contentType === 'string' ? value.contentType.toLowerCase() : ''
  const contentBase64 = typeof value.contentBase64 === 'string' ? value.contentBase64 : ''
  if (!allowedImageTypes.has(contentType)) throw new Error('Only PNG, JPG, WEBP, and GIF images can be attached.')
  if (!contentBase64 || contentBase64.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(contentBase64)) {
    throw new Error('An image attachment is not valid Base64 data.')
  }

  let binary: string
  try { binary = atob(contentBase64) } catch { throw new Error('An image attachment could not be decoded.') }
  const byteLength = binary.length
  if (byteLength === 0 || byteLength > MAX_ATTACHMENT_BYTES) throw new Error('Each attached image must be 1.5 MB or smaller.')

  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  const startsWith = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte)
  const isPng = contentType === 'image/png' && startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
  const isJpeg = contentType === 'image/jpeg' && startsWith(0xff, 0xd8, 0xff)
  const isGif = contentType === 'image/gif' && (startsWith(0x47, 0x49, 0x46, 0x38, 0x37, 0x61) || startsWith(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))
  const isWebp = contentType === 'image/webp' && startsWith(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  if (!isPng && !isJpeg && !isGif && !isWebp) throw new Error('An attachment does not match its image type.')

  const extension = contentType === 'image/jpeg' ? 'jpg' : contentType.slice('image/'.length)
  const requestedName = typeof value.filename === 'string' ? value.filename : ''
  const stem = requestedName.replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 40) || `screenshot-${index + 1}`
  return { filename: `${stem}.${extension}`, content: contentBase64 }
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') {
      return Response.json({ ok: false, error: 'Method not allowed.' }, { status: 405 })
    }

    let body: { category?: string; message?: string; attachments?: FeedbackAttachment[] }
    try {
      body = await req.json()
    } catch {
      return Response.json({ ok: false, error: 'Invalid request body.' }, { status: 400 })
    }

    const category = body.category?.trim() ?? ''
    const message = body.message?.trim() ?? ''
    const rawAttachments = body.attachments ?? []

    if (!allowedCategories.has(category)) {
      return Response.json({ ok: false, error: 'Choose a valid feedback type.' }, { status: 400 })
    }
    if (message.length < 5 || message.length > 2000) {
      return Response.json({ ok: false, error: 'Feedback must be between 5 and 2000 characters.' }, { status: 400 })
    }
    if (!Array.isArray(rawAttachments) || rawAttachments.length > MAX_ATTACHMENTS) {
      return Response.json({ ok: false, error: 'You can attach up to two images.' }, { status: 400 })
    }

    let attachments: Array<{ filename: string; content: string }>
    try {
      attachments = rawAttachments.map((attachment, index) => decodeAttachment(attachment, index))
    } catch (error) {
      return Response.json({ ok: false, error: error instanceof Error ? error.message : 'Invalid image attachment.' }, { status: 400 })
    }
    if (attachments.length && !(RESEND_API_KEY && FEEDBACK_TO_EMAIL && RESEND_FROM_EMAIL)) {
      return Response.json({ ok: false, error: 'Image feedback email is not configured. Please try again later.' }, { status: 503 })
    }

    // withSupabase exposes the authenticated user's ID as userClaims.id (not userClaims.sub).
    const userId = ctx.userClaims?.id
    const userEmail = ctx.userClaims?.email ?? ''
    if (!userId) {
      return Response.json({ ok: false, error: 'User identity is missing.' }, { status: 401 })
    }

    const { error: insertError } = await ctx.supabase.from('feedback').insert({ user_id: userId, category, message })
    if (insertError) {
      console.error('Feedback insert failed', insertError)
      return Response.json({ ok: false, error: 'Could not save feedback.' }, { status: 500 })
    }

    let emailSent = false
    if (RESEND_API_KEY && FEEDBACK_TO_EMAIL && RESEND_FROM_EMAIL) {
      const subject = `[Liba Bilancia] New ${category} feedback`
      const safeMessage = escapeHtml(message).replaceAll('\n', '<br />')
      const safeEmail = escapeHtml(userEmail || 'Unknown account')
      const safeCategory = escapeHtml(category)
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_API_KEY}` },
          body: JSON.stringify({
            from: RESEND_FROM_EMAIL,
            to: [FEEDBACK_TO_EMAIL],
            reply_to: userEmail || undefined,
            subject,
            html: `<div style="font-family:Arial,sans-serif;max-width:680px;line-height:1.6"><h2>Liba Bilancia feedback</h2><p><strong>Type:</strong> ${safeCategory}</p><p><strong>From:</strong> ${safeEmail}</p><hr /><p>${safeMessage}</p><p>${attachments.length ? `${attachments.length} screenshot${attachments.length === 1 ? '' : 's'} attached.` : ''}</p></div>`,
            attachments,
          }),
        })
        if (response.ok) emailSent = true
        else console.error('Resend rejected feedback email', await response.text())
      } catch (error) {
        console.error('Feedback email failed', error)
      }
    }

    if (attachments.length && !emailSent) {
      return Response.json({ ok: false, error: 'Your feedback text was saved, but the images could not be emailed. Please try sending the images again.' }, { status: 502 })
    }
    return Response.json({ ok: true, emailSent })
  }),
}
