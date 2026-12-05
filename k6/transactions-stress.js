import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '10s', target: 15 }, // Carga inicial
    { duration: '20s', target: 15 }, // Punto de estrés: 15 usuarios concurrentes
    { duration: '15s', target: 25 }, // Pico máximo de estrés
    { duration: '10s', target: 0 },  // Recuperación
  ],
  thresholds: {
    http_req_duration: ['p(95)<10000'], // 95% de peticiones por debajo de 10000ms bajo estrés
    http_req_failed: ['rate<0.05'],   // Tasa de fallo menor al 5%
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000/api';

// Se ejecuta 1 sola vez antes de la prueba para autenticar y conseguir el JWT
export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      email: __ENV.TEST_EMAIL || 'ariadna@test.com',
      password: __ENV.TEST_PASSWORD || 'password456',
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  let token = '';
  if (loginRes.cookies.access_token && loginRes.cookies.access_token.length > 0) {
    token = loginRes.cookies.access_token[0].value;
  } else {
    try {
      const body = JSON.parse(loginRes.body);
      token = body.access_token || body.token || '';
    } catch (_) {}
  }

  return {
    token,
    subAccountId: __ENV.SUB_ACCOUNT_ID || '',
  };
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

  // 1. Consulta de transacciones (GET /transactions)
  const getRes = http.get(`${BASE_URL}/transactions`, params);
  check(getRes, {
    'GET /transactions status 200': (r) => r.status === 200,
  });

  // 2. Creación de transacción (POST /transactions) si se proporcionó SUB_ACCOUNT_ID
  if (data.subAccountId) {
    const txPayload = JSON.stringify({
      amount: 10.5,
      type: 'EXPENSE',
      isCreditCard: false,
      concept: 'Prueba estrés k6',
      description: 'Transacción automatizada de rendimiento',
      transactionDate: new Date().toISOString(),
      subAccountId: data.subAccountId,
    });

    const postRes = http.post(`${BASE_URL}/transactions`, txPayload, params);
    check(postRes, {
      'POST /transactions status 201': (r) => r.status === 201,
    });
  }

  sleep(1);
}