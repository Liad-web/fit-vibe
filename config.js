// FIT&VIBE settings. The two Supabase values are public by design (they are safe to be in the app).
// Never put the "secret" / "service_role" key here.
window.FV_CONFIG = {
  supabaseUrl: "https://eeitkqwwasskbmwoaekh.supabase.co",
  supabaseKey: "sb_publishable_q0qS5O8Kt-H633oWYUBRaQ_u8h5_RBu",
  // Later, for AI chat / photo recognition: the URL of a small server function that talks to the AI.
  // While this is null the app runs fully without AI.
  aiEndpoint: null,
};
