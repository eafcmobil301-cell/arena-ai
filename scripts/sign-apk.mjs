// امضای APK با apk_sign_ts (v1+v2+v3)
// مصرف: node scripts/sign-apk.mjs <unsigned.apk> <signed.apk> <keystore.jks> <pass>
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { ApkSigner, SigningKey, convertToPEM } from 'apk_sign_ts';

const [inApk, outApk, ksPath, ksPass] = process.argv.slice(2);
if (!inApk || !outApk || !ksPath) {
  console.error('usage: node sign-apk.mjs <in> <out> <jks> [pass]');
  process.exit(2);
}
const apk = new Uint8Array(readFileSync(inApk));
const ks = new Uint8Array(readFileSync(ksPath));
const { privateKey, certificate } = await convertToPEM(ks, ksPass || 'android', 'jks');
const signer = new ApkSigner({ signingKey: SigningKey.fromPEM(privateKey, certificate) });
const { signedApk } = await signer.sign(apk);
writeFileSync(outApk, Buffer.from(signedApk));
console.log(`signed: ${outApk} (${signedApk.length} bytes)`);
