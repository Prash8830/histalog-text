export function GET(): Response {
  return Response.json({
    ok: true,
    service: 'histalog-text',
    text_us: process.env.LINQ_PHONE_NUMBER || '+13102701048',
    model: process.env.NEBIUS_MODEL_ID || 'deepseek-ai/DeepSeek-V4.1-Flash-1017-fast',
    configured: {
      linq: !!process.env.LINQ_API_KEY,
      webhook_secret: !!process.env.LINQ_WEBHOOK_SECRET,
      whatsapp: !!process.env.LINQ_WHATSAPP_API_KEY && !!process.env.LINQ_WHATSAPP_WEBHOOK_SECRET,
      nebius: !!process.env.NEBIUS_API_KEY,
      database: !!process.env.SUPABASE_SERVICE_KEY,
    },
    time: new Date().toISOString(),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
