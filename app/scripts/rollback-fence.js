// Explicit maintenance tool. Does not load .env or use a default database.
const {Pool}=require('pg');
async function fence(pool, enabled) {
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout='5s'");
    await c.query('SELECT pg_advisory_xact_lock(734153,0)');
    if(enabled) await c.query(`CREATE OR REPLACE FUNCTION public.footprint_maintenance_reject() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'FootPrint maintenance write fence' USING ERRCODE='55000'; END $$`);
    const tables=(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;
    for(const {tablename} of tables) {
      const name='"'+tablename.replaceAll('"','""')+'"';
      await c.query(`DROP TRIGGER IF EXISTS footprint_maintenance_fence ON public.${name}`);
      if(enabled) await c.query(`CREATE TRIGGER footprint_maintenance_fence BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.${name}
        FOR EACH STATEMENT EXECUTE FUNCTION public.footprint_maintenance_reject()`);
    }
    if(!enabled) await c.query('DROP FUNCTION IF EXISTS public.footprint_maintenance_reject()');
    await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
}
module.exports={fence};
if(require.main===module) {
  const action=process.argv[2];
  if(!['enable','disable'].includes(action)||!process.env.DATABASE_URL) throw Error('Set DATABASE_URL explicitly; rollback-fence.js enable|disable');
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  fence(pool,action==='enable').then(()=>console.log('Maintenance fence '+action)).catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>pool.end());
}
