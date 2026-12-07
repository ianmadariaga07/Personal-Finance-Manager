import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 2,          // 2 usuarios virtuales: solo valida salud básica
  duration: '30s', // Corrida rápida de 30 segundos
  thresholds: {
    http_req_duration: ['p(95)<2000'], // 95% de respuestas debajo de 2s
    http_req_failed: ['rate<0.01'],    // Menos de 1% de fallos (ideal: 0%)
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000/api';

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      email: __ENV.TEST_EMAIL || 'ariadna@test.com',
      password: __ENV.TEST_PASSWORD || 'password456',
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  check(loginRes, {
    'Smoke Login status 200 o 201': (r) => r.status === 200 || r.status === 201,
  });

  let token = '';
  if (loginRes.cookies.access_token && loginRes.cookies.access_token.length > 0) {
    token = loginRes.cookies.access_token[0].value;
  }

  return { token };
}

export default function (data) {
  const params = {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.token}`,
    },
    cookies: {
      access_token: data.token,
    },
  };

  const meRes = http.get(`${BASE_URL}/users/me`, params);
  check(meRes, { 'GET /users/me 200': (r) => r.status === 200 });

  const subRes = http.get(`${BASE_URL}/sub-accounts`, params);
  check(subRes, { 'GET /sub-accounts 200': (r) => r.status === 200 });

  const txRes = http.get(`${BASE_URL}/transactions`, params);
  check(txRes, { 'GET /transactions 200': (r) => r.status === 200 });

  const cardsRes = http.get(`${BASE_URL}/cards`, params);
  check(cardsRes, { 'GET /cards 200': (r) => r.status === 200 });

  sleep(1);
}