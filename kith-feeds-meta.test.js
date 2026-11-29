const fs=require('fs'),assert=require('assert');
const src=fs.readFileSync(__dirname+'/kith-feeds.gs','utf8');
const a=src.indexOf('function isMetaSender'),b=src.indexOf('function parseFrom');
eval(src.slice(a,b).replace('const META_SKIP','var META_SKIP'));
// 1. lead form email, label: value
let r=parseMetaMail('You have a new lead from Bodywork Quote form',
`KITH Cars Group received a new lead.
Full name: Jordan Hayes
Phone number: 07912 345678
Email: jordan.h@gmail.com
Car registration: ab12 cde
What needs doing?: Scratch on rear bumper
View lead in Meta Business Suite https://business.facebook.com/x`,'notification@facebookmail.com');
assert.equal(r.kind,'lead');assert.equal(r.name,'Jordan Hayes');assert.match(r.phone,/07912/);
assert.equal(r.email,'jordan.h@gmail.com');assert.equal(r.reg,'AB12 CDE');assert.match(r.text,/rear bumper/);assert.equal(r.platform,'facebook');
// 2. label on one line, value on the next (Meta's newer layout)
r=parseMetaMail('New lead: Free accident repair quote',
`Name
Priya Shah
Phone
+44 7700 900123
Email
priya@outlook.com`,'leads@facebookmail.com');
assert.equal(r.name,'Priya Shah');assert.match(r.phone,/7700 900123/);assert.equal(r.email,'priya@outlook.com');
// 3. Instagram message notification
r=parseMetaMail('Sam Taylor sent you a message','Sam Taylor sent you a message\nHi how much for a full service on a 2016 Golf?\nReply\nView on Instagram','no-reply@mail.instagram.com');
assert.equal(r.kind,'message');assert.equal(r.platform,'instagram');assert.equal(r.name,'Sam Taylor');assert.match(r.text,/full service/);
// 4. Facebook page message
r=parseMetaMail('New message from Dan Brooks on Messenger','Dan Brooks sent a message to KITH Cars\nCan you do my MOT tomorrow? reg KY19 XFB\nReply on Messenger','notification@facebookmail.com');
assert.equal(r.name,'Dan Brooks');assert.equal(r.reg,'KY19 XFB');
// 5. not leads
assert.equal(parseMetaMail('Your ad was approved','Your ad is now running','notification@facebookmail.com'),null);
assert.equal(parseMetaMail('Login code for Facebook','123456 is your code','security@facebookmail.com'),null);
assert.equal(parseMetaMail('Your receipt from Meta ads','£20.00 charged','advertise-noreply@support.facebook.com'),null);
assert.equal(parseMetaMail('Jane commented on your post','nice','notification@facebookmail.com'),null);
assert.ok(isMetaSender('notification@facebookmail.com'));assert.ok(isMetaSender('x@support.facebook.com'));
assert.ok(!isMetaSender('jordan@gmail.com'));
console.log('all Meta email tests pass');
