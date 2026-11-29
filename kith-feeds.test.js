// Email reader (kith-feeds.gs mailToLead): which emails become leads, and what they carry.
// Run: node kith-feeds.test.js
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'kith-feeds.gs'), 'utf8') + ';this.mailToLead=mailToLead;', ctx);
const own = ['kithcarsinfo@gmail.com', 'llogkith@gmail.com'];
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) pass++; else { fail++; console.log('  ✗ ' + msg); } };
const read = (from, subject, body) => ctx.mailToLead({ from, subject, body, own });

let r = read('Facebook <notification@facebookmail.com>', 'Priya Shah sent you a message', 'Priya Shah sent a message to KITH Cars:\n\n"How much for pads on WR19 KXT? 07700 900412"\n\nReply\nMeta Platforms, Inc.');
ok(r && r.source === 'facebook' && r.name === 'Priya Shah' && r.phone === '07700900412' && r.reg === 'WR19KXT', 'Facebook message alert becomes a lead');
r = read('Meta Business Suite <notification@business.facebook.com>', 'jaydn.r sent you a message on Instagram', 'jaydn.r sent you a message on Instagram\n\ndo u do stage 1 remaps\n\nView message');
ok(r && r.source === 'instagram' && r.name === 'jaydn.r', 'Instagram message alert becomes a lead');
r = read('Meta for Business <notification@facebookmail.com>', 'You have a new lead', 'You have a new lead\n\nFull name: Daniel Okafor\nPhone number: +447700900233\nEmail: d@example.com\nWhat needs doing?: Rear bumper\n\nView lead');
ok(r && r.name === 'Daniel Okafor' && r.phone === '+447700900233' && r.email === 'd@example.com' && /bumper/.test(r.text), 'Meta lead-form alert carries the answers');
r = read('TikTok <no-reply@account.tiktok.com>', 'civic.kev sent you a message', 'civic.kev sent you a message\n\nhow much for a respray\n\nOpen TikTok');
ok(r && r.source === 'tiktok', 'TikTok message alert becomes a lead');
r = read('Book My Garage <noreply@bookmygarage.com>', 'New booking: Full service', 'New booking received\n\nCustomer name: Sarah Mills\nPhone: 07700 900519\nRegistration: GU17 HBF');
ok(r && r.source === 'bmg' && r.name === 'Sarah Mills' && r.phone, 'Book My Garage booking becomes a lead (no-reply sender no longer dropped)');
r = read('Logan <llogkith@gmail.com>', 'Fwd: Ahmed sent you a message', '\n---------- Forwarded message ---------\nFrom: Facebook <notification@facebookmail.com>\nSubject: Ahmed sent you a message\n\nAhmed sent a message:\n\n"MOT tomorrow? KP15 XHA"\n\nReply');
ok(r && r.source === 'facebook' && r.name === 'Ahmed' && r.reg === 'KP15XHA', 'forwarded Meta alert is read as the original');
r = read('Sam <sam@example.com>', 'Fwd: Claim letter', 'Can you repair this? 07700 900999\n\n---------- Forwarded message ---------\nFrom: Aviva <claims@aviva.co.uk>\nSubject: Claim letter\n\nYour claim');
ok(r && r.email === 'sam@example.com' && /repair this/.test(r.text), 'a customer forwarding a letter stays the customer');
r = read('Jo <jo@example.com>', 'Fwd: Your estimate', 'Still valid? Book Monday\n\n---------- Forwarded message ---------\nFrom: KITH Cars <kithcarsinfo@gmail.com>\nSubject: Your estimate\n\n£240');
ok(r && r.email === 'jo@example.com', 'a customer forwarding our own quote stays the customer');
for (const [f, s, b, why] of [
  ['Facebook <security@facebookmail.com>', 'Your login code', 'Code 123456', 'login code'],
  ['Facebook <notification@facebookmail.com>', 'Your post reached 1,200 people', 'Boost it?', 'reach report'],
  ['Facebook <notification@facebookmail.com>', 'Your Page weekly summary', 'You have 3 new message from customers.', 'weekly summary'],
  ['Facebook <notification@facebookmail.com>', 'Your ad receipt', 'Payment £20. New message from Meta support', 'ad receipt'],
  ['Facebook <notification@facebookmail.com>', 'Bob recommended KITH Cars', 'Bob left a review. New message from Facebook', 'review'],
  ['Book My Garage <noreply@bookmygarage.com>', 'Your invoice for November', 'Total £40. Call 0330 123 4567', 'BMG invoice'],
  ['Book My Garage <noreply@bookmygarage.com>', 'Booking cancelled: Full service', 'Customer name: Sarah', 'BMG cancellation'],
  ['Web3Forms <notify@web3forms.com>', 'New quote request', 'Name: x', 'website form copy'],
  ['Halfords <news@halfords.com>', 'Black Friday', 'Big deals\n\nunsubscribe', 'newsletter'],
]) ok(read(f, s, b) === null, why + ' is ignored');
r = read('Mark Evans <fleet@riverside.example>', 'MOTs for our vans', 'We run 4 Transits. KX20 FNB. Call 020 7946 0381');
ok(r && r.source === 'email' && r.phone === '02079460381' && r.reg === 'KX20FNB', 'ordinary email picks out phone and reg');
// on a personal Gmail only platform alerts count
ok(ctx.mailToLead({ from: 'Mum <mum@example.com>', subject: 'Sunday lunch', body: 'See you at 1', own, alertsOnly: true }) === null, 'personal mail ignored in alerts-only mode');
ok(!!ctx.mailToLead({ from: 'Facebook <notification@facebookmail.com>', subject: 'Priya sent you a message', body: 'Priya sent a message:\n\nprice for pads?', own, alertsOnly: true }), 'alerts still read in alerts-only mode');
console.log((fail ? '✗ ' : '✓ ') + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
process.exit(fail ? 1 : 0);
