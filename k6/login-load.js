import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '10s', target: 10 }, // Sube a 10 usuarios virtuales en 10s
    { duration: '20s', target: 20 }, // Mantiene 20 usuarios simultáneos por 20s
    { duration: '10s', target: 0 },  // Baja gradualmente a 0
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'], // El 95% de los logins deben responder en menos de 500ms
    http_req_failed: ['rate<0.01'],   // Menos del 1% de errores permitidos
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000/api';

export default function () {
  const payload = JSON.stringify({
    email: __ENV.TEST_EMAIL || 'ariadna@test.com',
    password: __ENV.TEST_PASSWORD || 'password456',
  });

  const params = {
    headers: { 'Content-Type': 'application/json' },
  };

  const res = http.post(`${BASE_URL}/auth/login`, payload, params);

  check(res, {
    'status es 200 o 201': (r) => r.status === 200 || r.status === 201,
    'devuelve userId o token': (r) => r.body.includes('userId') || r.cookies.access_token !== undefined,
  });

  sleep(1);
}