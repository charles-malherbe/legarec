import { firebaseAccountOf } from '@legarec/contracts';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FcmGateway, type PushHttp } from './fcm';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY = JSON.stringify({
  type: 'service_account',
  project_id: 'legarec-essai',
  client_email: 'firebase-adminsdk@legarec-essai.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  token_uri: 'https://ailleurs.exemple.fr/token',
});
const account = firebaseAccountOf(KEY)!;
const answer = (status: number, body: unknown) => ({ status, json: () => Promise.resolve(body) });

describe('Firebase', () => {
  it('reads the file of the key, and nothing else', () => {
    expect(account).toEqual({
      type: 'service_account',
      project_id: 'legarec-essai',
      client_email: 'firebase-adminsdk@legarec-essai.iam.gserviceaccount.com',
      private_key: account.private_key,
    });
    for (const wrong of ['', '{', '{}', KEY.replace('service_account', 'authorized_user'), KEY.replace('legarec-essai"', '../autre"'), KEY.slice(0, -1)])
      expect(firebaseAccountOf(wrong)).toBeNull();
  });

  it('proves who we are to Google alone, then sends a message that names nobody', async () => {
    const asked: { url: string; headers: Record<string, string>; body: string }[] = [];
    const http: PushHttp = (url, { headers, body }) => {
      asked.push({ url, headers, body });
      return Promise.resolve(url.endsWith('/token') ? answer(200, { access_token: 'jeton' }) : answer(200, { name: 'projects/x/messages/1' }));
    };
    const send = await new FcmGateway(http, () => 1_800_000_000_000).open(account);
    expect(await send('telephone', 'Un envoi n’est pas parti.')).toBe('SENT');
    expect(asked.map(({ url }) => url)).toEqual(['https://oauth2.googleapis.com/token', 'https://fcm.googleapis.com/v1/projects/legarec-essai/messages:send']);
    const [head, claims, seal] = new URLSearchParams(asked[0]!.body).get('assertion')!.split('.') as [string, string, string];
    expect(createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(publicKey, seal, 'base64url')).toBe(true);
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    });
    expect(asked[1]!.headers.Authorization).toBe('Bearer jeton');
    expect(JSON.parse(asked[1]!.body)).toEqual({
      message: {
        token: 'telephone',
        notification: { title: 'Legarec', body: 'Un envoi n’est pas parti.' },
        android: { priority: 'HIGH', ttl: '86400s', notification: { channel_id: 'legarec', visibility: 'PUBLIC' } },
      },
    });
  });

  it('says that a phone is gone, that a message failed, and that a key is refused', async () => {
    const sending = async (status: number, body: unknown) => {
      const send = await new FcmGateway((url) => Promise.resolve(url.endsWith('/token') ? answer(200, { access_token: 'j' }) : answer(status, body))).open(
        account,
      );
      return send('telephone', 'x');
    };
    expect(await sending(404, { error: { details: [{ '@type': 'fcm', errorCode: 'UNREGISTERED' }] } })).toBe('GONE');
    // The project, not the phone: nobody is forgotten.
    expect(await sending(404, { error: { message: 'project not found' } })).toBe('FAILED');
    expect(await sending(503, 'indisponible')).toBe('FAILED');
    await expect(new FcmGateway(() => Promise.resolve(answer(400, {}))).open(account)).rejects.toThrow('PROVIDER_REFUSED_KEY');
    await expect(new FcmGateway(() => Promise.resolve(answer(502, {}))).open(account)).rejects.toThrow('PROVIDER_FAILED');
  });
});
