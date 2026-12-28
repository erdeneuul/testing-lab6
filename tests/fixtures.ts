import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { STUDENT } from '../student';

export { expect, STUDENT };

/**
 * Fixture api: до каждого теста входит через API и сбрасывает СВОЁ пространство
 * (корзина и заказы удаляются, остатки восстанавливаются).
 * После упавшего теста сначала сохраняет корзину и заказы в отчёт.
 */
export const test = base.extend<{ api: APIRequestContext }>({
  api: [async ({ playwright, baseURL }, use, testInfo) => {
    if (!STUDENT.username || !STUDENT.group) throw new Error('Задайте переменные STUDENT_NAME и STUDENT_GROUP');

    const anonymous = hideHeaders(await playwright.request.newContext({ baseURL, timeout: 15_000 }));
    const login = await anonymous.post('/api/v1/auth/login', { data: STUDENT });
    expect(login.status()).toBe(200);
    const { access_token } = await login.json();
    await anonymous.dispose();

    const api = hideHeaders(await playwright.request.newContext({
      baseURL,
      timeout: 15_000,
      extraHTTPHeaders: { Authorization: `Bearer ${access_token}` },
    }));
    const reset = await api.post('/api/v1/workspace/reset', { data: { confirm: true } });
    expect(reset.status()).toBe(204);

    await use(api);

    if (testInfo.status !== testInfo.expectedStatus) {
      for (const name of ['cart', 'orders']) {
        const response = await api.get(`/api/v1/${name}`);
        await testInfo.attach(`${name}.json`, { body: await response.body(), contentType: 'application/json' });
      }
    }
    await api.post('/api/v1/auth/logout');
    await api.dispose();
  }, { auto: true }],
});

/**
 * Журналы публичного репозитория видны всем, а Playwright при сетевой ошибке печатает
 * заголовки запроса вместе с токеном. Оставляем только первую строку ошибки.
 * Тест при этом всё равно падает.
 */
function hideHeaders(context: APIRequestContext) {
  const methods = context as unknown as Record<'get' | 'post', (url: string, options?: object) => Promise<unknown>>;
  for (const method of ['get', 'post'] as const) {
    const original = methods[method].bind(context);
    methods[method] = async (url, options) => {
      try {
        return await original(url, options);
      } catch (error) {
        const reason = (error as Error).message.split('\n')[0];
        throw new Error(`Запрос ${method.toUpperCase()} ${url} не выполнен: ${reason}`);
      }
    };
  }
  return context;
}

export async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('ФИО').fill(STUDENT.username);
  await page.getByLabel('Группа').fill(STUDENT.group);
  await page.getByRole('button', { name: 'Войти в магазин' }).click();
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible();
}

export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Выйти' }).click();
  await expect(page.getByRole('button', { name: 'Войти в магазин' })).toBeVisible();
}

export async function openSection(page: Page, name: 'Каталог' | 'Корзина' | 'Мои заказы') {
  await page.getByRole('navigation').getByRole('link', { name, exact: true }).click();
}

/** Кнопка «+ В корзину» в каталоге; ждём уведомление и закрываем его. */
export async function addFromCatalog(page: Page, product: string) {
  await page.getByRole('button', { name: `В корзину: ${product}` }).click();
  await expect(page.getByText(`${product} — добавлено в корзину`)).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
}

/** Карточка товара: задать количество и добавить. */
export async function addFromCard(page: Page, product: string, quantity: number) {
  await openSection(page, 'Каталог');
  await page.getByRole('link', { name: product, exact: true }).last().click();
  await expect(page.getByRole('heading', { level: 1, name: product })).toBeVisible();
  await page.getByLabel('Количество').fill(String(quantity));
  await page.getByRole('button', { name: 'Добавить в корзину' }).click();
  await expect(page.getByText(`${product} — добавлено в корзину`)).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть уведомление' }).click();
}

export function cartRow(page: Page, product: string) {
  return page.getByRole('article').filter({ has: page.getByRole('heading', { name: product, exact: true }) });
}

export async function expectRow(page: Page, product: string, quantity: number, lineTotal: string) {
  const row = cartRow(page, product);
  await expect(row.getByRole('spinbutton')).toHaveValue(String(quantity));
  await expect(row.locator('strong')).toHaveText(lineTotal);
}

/** Значение из блока сумм: «Товары», «Скидка», «Доставка», «Итого». */
export function amount(page: Page, label: string) {
  return page.getByRole('complementary').getByRole('term')
    .filter({ hasText: label }).locator('xpath=following-sibling::*[1]');
}

export async function addViaApi(api: APIRequestContext, product_id: string, quantity: number) {
  const response = await api.post('/api/v1/cart/items', { data: { product_id, quantity } });
  expect(response.status()).toBe(200);
}
