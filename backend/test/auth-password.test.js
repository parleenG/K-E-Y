import test from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword} from '../src/routes/auth.js';
test('scrypt hashes are salted and verify only the correct password',async()=>{
 const a=await hashPassword('a-long-test-password-123'),b=await hashPassword('a-long-test-password-123');
 assert.match(a,/^scrypt\\$16384\\$8\\$1\\$/);assert.notEqual(a,b);
 assert.equal(await verifyPassword('a-long-test-password-123',a),true);
 assert.equal(await verifyPassword('wrong-password',a),false);
});
test('password policy rejects short and oversized values',async()=>{
 await assert.rejects(hashPassword('short'),/12 and 256/);
 await assert.rejects(hashPassword('x'.repeat(257)),/12 and 256/);
});
test('malformed stored hashes fail closed',async()=>assert.equal(await verifyPassword('some-password-here','invalid'),false));
