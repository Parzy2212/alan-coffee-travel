export type InvitationRole = 'manager' | 'cashier' | 'viewer'

export type InvitationDetails = {
  found: boolean
  email?: string
  role?: InvitationRole
  status?: string
  expires_at?: string
  shop_name?: string
  inviter_name?: string
  message?: string
}

export async function getInvitationDetails(token: string): Promise<InvitationDetails> {
  const { authClient } = await import('./supabase-auth')
  const { data } = await authClient.rpc('get_invitation_details', { p_token: token })
  return (data as InvitationDetails) ?? { found: false }
}

export async function acceptInvitation(
  token: string,
  userId: string,
): Promise<{ success: boolean; error?: string; shop_id?: string }> {
  const { authClient } = await import('./supabase-auth')
  const { data, error } = await authClient.rpc('accept_shop_invitation', {
    p_token: token,
    p_user_id: userId,
  })
  if (error) return { success: false, error: `ตอบรับคำเชิญไม่ได้ ลองใหม่อีกครั้ง ถ้ายังไม่ได้ แจ้งเจ้าของร้าน (รายละเอียด: ${error.message})` }
  const result = data as { success: boolean; error?: string; shop_id?: string } | null
  if (!result) return { success: false, error: 'ตอบรับคำเชิญไม่ได้ ลองใหม่อีกครั้ง' }
  if (!result.success) return { ...result, error: ACCEPT_ERRORS[result.error ?? ''] ?? result.error }
  return result
}

// Keys are the exact error strings returned by accept_shop_invitation (migrations 079, 080).
const ACCEPT_ERRORS: Record<string, string> = {
  'Not signed in': 'กรุณาเข้าสู่ระบบก่อนตอบรับคำเชิญ',
  'Invitation not found or expired': 'คำเชิญนี้ใช้ไม่ได้แล้ว (หมดอายุ ถูกยกเลิก หรือตอบรับไปแล้ว) ขอลิงก์ใหม่จากเจ้าของร้าน',
  'Email mismatch': 'คำเชิญนี้ส่งถึงอีเมลอื่น ออกจากระบบแล้วเข้าด้วยอีเมลที่ได้รับเชิญ',
  'Email not confirmed': 'อีเมลของบัญชีนี้ยังไม่ได้ยืนยัน เปิดอีเมลยืนยันที่ระบบส่งไปแล้วกดลิงก์ จากนั้นกลับมาตอบรับอีกครั้ง',
  'Already an owner of this shop': 'บัญชีนี้เป็นเจ้าของร้านนี้อยู่แล้ว ไม่ต้องตอบรับคำเชิญ',
  'Already a member with a higher role': 'บัญชีนี้มีบทบาทในร้านสูงกว่าคำเชิญนี้อยู่แล้ว จึงไม่เปลี่ยน ถ้าต้องการเปลี่ยนบทบาท ให้เจ้าของร้านเปลี่ยนที่หน้าทีม',
}

export function buildInviteLink(token: string): string {
  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://alan-coffee-travel.vercel.app'
  return `${origin}/accept-invite?token=${encodeURIComponent(token)}`
}

export function roleLabel(role: string): string {
  return { owner: 'เจ้าของ', manager: 'ผู้จัดการ', cashier: 'แคชเชียร์', viewer: 'ผู้ดู' }[role] ?? role
}

export function isExpired(expiresAt: string): boolean {
  return new Date(expiresAt) < new Date()
}
