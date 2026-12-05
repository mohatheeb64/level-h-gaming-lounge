const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const webpush = require('web-push');
const file = path.resolve('.env.local');
if (!fs.existsSync(file)) { console.error('Run from the existing Level H project containing .env.local.'); process.exit(1); }
const existing = fs.readFileSync(file, 'utf8');
const names = ['LEVELH_VAPID_PUBLIC_KEY','LEVELH_VAPID_PRIVATE_KEY','LEVELH_PUSH_DISPATCH_SECRET'];
const found = names.filter(name => new RegExp('^\\s*' + name + '\\s*=', 'm').test(existing));
if (found.length) {
    if (found.length !== names.length) { console.error('Partial mobile key setup found. Complete or remove those three entries locally, then retry.'); process.exit(1); }
    console.log('All three mobile key names already exist. Existing keys were not changed.');
} else {
    const keys = webpush.generateVAPIDKeys();
    const secret = crypto.randomBytes(32).toString('hex');
    fs.appendFileSync(file, '\n# Level H v1.8 mobile push (keep private)\nLEVELH_VAPID_PUBLIC_KEY=' + keys.publicKey + '\nLEVELH_VAPID_PRIVATE_KEY=' + keys.privateKey + '\nLEVELH_PUSH_DISPATCH_SECRET=' + secret + '\n');
    console.log('Three mobile keys added to .env.local. No existing keys changed.');
}
console.log('Copy the new entries to Netlify live app keys. Copy LEVELH_PUSH_DISPATCH_SECRET value only into Supabase Vault as levelh_mobile_push_dispatch. Never paste values into chat or commit .env.local.');
