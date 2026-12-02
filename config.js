// FIT&VIBE settings. The two Supabase values are public by design (they are safe to be in the app).
// Never put the "secret" / "service_role" key here.
window.FV_CONFIG = {
  supabaseUrl: "YOUR_SUPABASE_URL",
  supabaseKey: "YOUR_SUPABASE_ANON_KEY",
  // Later, for AI chat / photo recognition: the URL of a small server function that talks to the AI.
  // While this is null the app runs fully without AI.
  aiEndpoint: null,
};
