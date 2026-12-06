#!/usr/bin/env node
'use strict';
// Make a password hash for APP_USERS (AUTH_MODE=password).
//   node scripts/hash-password.js "Full Name" email@cookcountyhealth.org "Program Lead" "the password"
// Prints one JSON object. Put the objects in a JSON array in the APP_USERS environment variable.
const auth = require('../lib/auth');
const [name, email, role, password] = process.argv.slice(2);
if (!name || !email || !role || !password) { console.error('Usage: node scripts/hash-password.js "Full Name" email "Role" "password"\nRoles: ' + auth.ROLE_NAMES.join(', ')); process.exit(1); }
if (!auth.ROLE_NAMES.includes(role)) { console.error('Unknown role "' + role + '". Roles: ' + auth.ROLE_NAMES.join(', ')); process.exit(1); }
if (password.length < 10) { console.error('Use a password of at least 10 characters.'); process.exit(1); }
const h = auth.hashPassword(password);
console.log(JSON.stringify({ name, email: email.toLowerCase(), role, salt: h.salt, hash: h.hash }));
