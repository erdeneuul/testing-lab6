import {
  test, expect, STUDENT, login, logout, openSection, addFromCatalog, addFromCard,
  cartRow, expectRow, amount, addViaApi,
} from './fixtures';

// Вариант 12. Идентификаторы товаров стенда: p02 — настольная лампа, p09 — кабель.
const LAMP = 'Настольная лампа';
const CABLE = 'Кабель';

test('T01. Вход показывает ФИО и группу, выход возвращает форму входа', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('banner')).toContainText(STUDENT.username);
  await expect(page.getByRole('banner')).toContainText(STUDENT.group);
  await logout(page);
  await expect(page.getByLabel('ФИО')).toBeVisible();
});

test('T02. Поиск «лампа» находит только лампы, очистка восстанавливает каталог', async ({ page, api }) => {
  const products: { name: string }[] = await (await api.get('/api/v1/products')).json();
  const allNames = products.map((p) => p.name);
  const expected = allNames.filter((name) => name.toLowerCase().includes('лампа'));
  expect(expected).toEqual([LAMP]);

  await login(page);
  const titles = page.getByRole('article').getByRole('heading', { level: 3 });
  await expect(titles).toHaveText(allNames);

  await page.getByLabel('Поиск по названию').fill('лампа');
  await page.getByRole('button', { name: 'Найти' }).click();
  await expect(titles).toHaveText(['Учебная ошибка']);

  await page.getByLabel('Поиск по названию').fill('');
  await page.getByRole('button', { name: 'Найти' }).click();
  await expect(titles).toHaveText(allNames);
});

test('T03. Лампа и два кабеля сохраняются в корзине после выхода и входа', async ({ page }) => {
  // Состав корзины на экране: выводится в журнал (вариант 12)
  const composition = async () => {
    const parts: string[] = [];
    for (const name of [LAMP, CABLE]) {
      parts.push(`${name} × ${await cartRow(page, name).getByRole('spinbutton').inputValue()}`);
    }
    return parts.join(', ');
  };

  await test.step('Сессия 1: вход и наполнение корзины', async () => {
    await login(page);
    await addFromCatalog(page, LAMP);
    await addFromCatalog(page, CABLE);
    await openSection(page, 'Корзина');
    await cartRow(page, CABLE).getByRole('spinbutton').fill('2');
    await cartRow(page, CABLE).getByRole('button', { name: 'Обновить' }).click();
  });

  await test.step('Сессия 1: корзина до выхода', async () => {
    await expectRow(page, LAMP, 1, '1 000,00 ₽');
    await expectRow(page, CABLE, 2, '800,00 ₽');
    console.log(`T03, сессия 1, корзина до выхода: ${await composition()}`);
    // soft: при ошибке тест всё равно будет Failed, но проверит и сохранение корзины
    await expect.soft(amount(page, 'Итого'), 'итог после изменения количества').toHaveText('2 100,00 ₽');
  });

  await test.step('Конец сессии 1: выход', async () => {
    await logout(page);
    console.log('T03: сессия 1 завершена (выход)');
  });

  await test.step('Начало сессии 2: новый вход', async () => {
    await login(page);
    console.log('T03: сессия 2 начата (новый вход)');
    await openSection(page, 'Корзина');
  });

  await test.step('Сессия 2: корзина после входа', async () => {
    await expect(page.getByRole('article')).toHaveCount(2);
    await expectRow(page, LAMP, 1, '1 000,00 ₽');
    await expectRow(page, CABLE, 2, '800,00 ₽');
    console.log(`T03, сессия 2, корзина после входа: ${await composition()}`);
    await expect(amount(page, 'Итого')).toHaveText('2 100,00 ₽');
  });
});

test('T04. Заказ без имени и адреса не создаётся, корзина сохраняется', async ({ page, api }) => {
  await addViaApi(api, 'p02', 1);
  await addViaApi(api, 'p09', 2);
  const cartBefore = await (await api.get('/api/v1/cart')).json();

  await login(page);
  await openSection(page, 'Корзина');
  const recipient = page.getByLabel('Имя получателя');
  const address = page.getByLabel('Адрес доставки');
  await recipient.fill('');
  await address.fill('');
  await page.getByRole('button', { name: 'Оформить заказ' }).click();

  // Ограничение формы: браузер сам не отправляет пустые обязательные поля
  expect(await recipient.evaluate((el: HTMLInputElement) => el.validity.valueMissing)).toBe(true);
  expect(await address.evaluate((el: HTMLTextAreaElement) => el.validity.valueMissing)).toBe(true);
  await expect(page).toHaveURL(/\/cart$/);
  await expectRow(page, LAMP, 1, '1 000,00 ₽');
  await expectRow(page, CABLE, 2, '800,00 ₽');

  // Дополнительно через API: отказ самого сервера
  const refused = await api.post('/api/v1/orders', { data: { recipient: '', address: '' } });
  expect(refused.status()).toBe(400);
  expect(await (await api.get('/api/v1/orders')).json()).toHaveLength(0);
  expect(await (await api.get('/api/v1/cart')).json()).toEqual(cartBefore);
});

test('T05. Покупка двух ламп и кабеля с STUDENT10 проходит целиком', async ({ page, api }, testInfo) => {
  const recipient = `Получатель ${Date.now()}`;
  const address = 'Москва, ул. Тестовая, д. 5';

  await login(page);
  await addFromCard(page, LAMP, 2);
  await addFromCard(page, CABLE, 1);
  await openSection(page, 'Корзина');
  await expectRow(page, LAMP, 2, '2 000,00 ₽');
  await expectRow(page, CABLE, 1, '400,00 ₽');

  await page.getByLabel('Промокод').fill('STUDENT10');
  await page.getByRole('button', { name: 'Применить' }).click();
  await expect(amount(page, 'Товары')).toHaveText('2 400,00 ₽');
  await expect(amount(page, 'Скидка')).toHaveText('−240,00 ₽');
  await expect(amount(page, 'Доставка')).toHaveText('300,00 ₽');
  await expect(amount(page, 'Итого')).toHaveText('2 460,00 ₽');

  await page.getByLabel('Имя получателя').fill(recipient);
  await page.getByLabel('Адрес доставки').fill(address);
  await page.getByRole('button', { name: 'Оформить заказ' }).click();

  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  const orderId = page.url().split('/').pop()!;
  await testInfo.attach('order-id.txt', { body: orderId, contentType: 'text/plain' });

  const main = page.getByRole('main');
  await expect(main.getByText(recipient, { exact: true })).toBeVisible();
  await expect(main.getByText(address, { exact: true })).toBeVisible();
  await expect(amount(page, 'Товары')).toHaveText('2 400,00 ₽');
  await expect(amount(page, 'Скидка')).toHaveText('−240,00 ₽');
  await expect(amount(page, 'Доставка')).toHaveText('300,00 ₽');
  await expect(amount(page, 'Итого')).toHaveText('2 460,00 ₽');
  await expect.soft(main.locator(`//strong[text()="${LAMP}"]/following-sibling::p`), 'количество ламп в заказе')
    .toHaveText('2 шт. × 1 000,00 ₽');
  await expect.soft(main.locator(`//strong[text()="${CABLE}"]/following-sibling::p`), 'количество кабелей в заказе')
    .toHaveText('1 шт. × 400,00 ₽');
  await expect(main.locator(`//strong[text()="${LAMP}"]/../following-sibling::strong`)).toHaveText('2 000,00 ₽');
  await expect(main.locator(`//strong[text()="${CABLE}"]/../following-sibling::strong`)).toHaveText('400,00 ₽');

  await openSection(page, 'Корзина');
  await expect(page.getByRole('heading', { name: 'Корзина', level: 1 })).toBeVisible();
  await expect(page.getByText('Загрузка…')).toBeHidden();
  await expect(page.getByRole('article')).toHaveCount(0);
  expect((await (await api.get('/api/v1/cart')).json()).items).toHaveLength(0);
});

test('T06. После повторного входа заказ из истории хранит получателя, адрес и итог', async ({ page, api }) => {
  const recipient = `История ${Date.now()}`;
  const address = 'Москва, ул. Архивная, д. 6';

  // Подготовка через API: та же покупка, что в тесте 5
  await addViaApi(api, 'p02', 2);
  await addViaApi(api, 'p09', 1);
  expect((await api.post('/api/v1/cart/promo', { data: { code: 'STUDENT10' } })).status()).toBe(200);
  const created = await api.post('/api/v1/orders', { data: { recipient, address } });
  expect(created.status()).toBe(201);
  const order = await created.json();

  await login(page);
  await logout(page);
  await login(page);
  await openSection(page, 'Мои заказы');
  await page.locator(`a[href="/orders/${order.id}"]`).click();

  const main = page.getByRole('main');
  await expect(main.getByText(recipient, { exact: true })).toBeVisible();
  await expect(main.getByText(address, { exact: true })).toBeVisible();
  await expect(amount(page, 'Итого')).toHaveText('2 460,00 ₽');
});

// ---------- Дополнительные проверки найденных дефектов ----------

test('T07. Повторное «В корзину» увеличивает количество', async ({ page }) => {
  await login(page);
  await addFromCatalog(page, CABLE);
  await addFromCatalog(page, CABLE);
  await openSection(page, 'Корзина');
  await expectRow(page, CABLE, 2, '800,00 ₽');
});

test('T08. Итог пересчитывается после изменения количества', async ({ page, api }) => {
  await addViaApi(api, 'p09', 1);
  await login(page);
  await openSection(page, 'Корзина');
  await expect(amount(page, 'Итого')).toHaveText('700,00 ₽');
  await cartRow(page, CABLE).getByRole('spinbutton').fill('2');
  await cartRow(page, CABLE).getByRole('button', { name: 'Обновить' }).click();
  await expect(amount(page, 'Товары')).toHaveText('800,00 ₽');
  await expect(amount(page, 'Итого')).toHaveText('1 100,00 ₽');
});

test('T09. Новый заказ не заменяет предыдущий', async ({ api }) => {
  const ids: string[] = [];
  for (const address of ['Адрес первый', 'Адрес второй']) {
    await addViaApi(api, 'p09', 1);
    const created = await api.post('/api/v1/orders', { data: { recipient: 'Проверка', address } });
    expect(created.status()).toBe(201);
    ids.push((await created.json()).id);
  }
  const orders: { id: string }[] = await (await api.get('/api/v1/orders')).json();
  expect.soft(new Set(ids).size, 'у двух заказов разные идентификаторы').toBe(2);
  expect(orders, 'в истории два заказа').toHaveLength(2);
});
