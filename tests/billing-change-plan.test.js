const crypto = require('crypto');
const { api, token, resetDb, createTeacher } = require('./helpers');

// Смена тарифа идёт внутри одной подписки Paddle. Сеть подменяем: в Paddle тесты не ходят.
describe('смена тарифа Paddle', () => {
  const realFetch = global.fetch;
  let calls;

  beforeEach(async () => {
    await resetDb();
    Object.assign(process.env, {
      PADDLE_API_KEY: 'k', PADDLE_WEBHOOK_SECRET: 's',
      PADDLE_PRICE_BASIC: 'pri_b', PADDLE_PRICE_PRO: 'pri_p', PADDLE_PRICE_SCHOOL: 'pri_s',
    });
    calls = [];
    global.fetch = async (url, opts) => {
      calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
      const price = calls[calls.length - 1].body.items[0].price_id;
      return { ok: true, status: 200, json: async () => ({ data: { status: 'active', items: [{ price: { id: price } }] } }) };
    };
  });
  afterEach(() => { global.fetch = realFetch; });

  const paid = async () => {
    const u = await createTeacher();
    await u.update({ plan: 'basic', paddleSubscriptionId: 'sub_1', subscriptionStatus: 'active' });
    return u;
  };
  const change = (u, plan) => api().post('/api/v1/billing/change-plan')
    .set('Authorization', `Bearer ${token(u)}`).send({ plan });

  test('меняет цену в той же подписке и включает новый тариф', async () => {
    const u = await paid();
    const res = await change(u, 'pro');
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/subscriptions\/sub_1$/);
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      body: { items: [{ price_id: 'pri_p', quantity: 1 }], proration_billing_mode: 'prorated_immediately' },
    });
    expect((await u.reload()).plan).toBe('pro');
  });

  test('платёж не прошёл — остаётся прежний тариф', async () => {
    const u = await paid();
    global.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { detail: 'declined' } }) });
    expect((await change(u, 'pro')).status).toBe(502);
    expect((await u.reload()).plan).toBe('basic');
  });

  test('без подписки, с чужим словом или тем же тарифом в Paddle не ходим', async () => {
    const free = await createTeacher();
    expect((await change(free, 'pro')).status).toBe(400);
    const u = await paid();
    expect((await change(u, 'free')).status).toBe(400);
    expect((await change(u, 'basic')).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  test('отмена старой подписки не снимает тариф, оплаченный новой', async () => {
    const u = await paid();
    const send = (id) => {
      const raw = JSON.stringify({
        event_type: 'subscription.canceled', occurred_at: new Date().toISOString(),
        data: { id, status: 'canceled', custom_data: { userId: u.id } },
      });
      const h1 = crypto.createHmac('sha256', 's').update(`1:${raw}`).digest('hex');
      return api().post('/api/v1/billing/webhook').set('Content-Type', 'application/json')
        .set('Paddle-Signature', `ts=1;h1=${h1}`).send(raw);
    };
    await send('sub_old');
    expect((await u.reload()).plan).toBe('basic');
    await send('sub_1');
    expect((await u.reload()).plan).toBe('free');
  });
});
