# UzBite — Кабинет ресторана

Самостоятельный кабинет ресторана на **PostgreSQL, Prisma, Express, React и Electron**. Заказы, покупки из публикаций, оплаты, отзывы и курьерские задания работают как демонстрационные сценарии внутри каждого аккаунта.

## Архитектура

```text
apps/desktop/           Кабинет ресторана на React и Vite (порт 8082), оболочка Electron
apps/backend/           Express + Prisma API (/api/health, /api/restaurant/*, порт 8181 в dev)
packages/shared/        Общие TypeScript-контракты, DTO и геометрия районов Ташкента
packages/finance-mcp/   Утилиты прежнего финансового модуля
prisma/                 Схема PostgreSQL, SQL-миграции и тестовые данные финансового модуля
scripts/                Локальный запуск PostgreSQL, .env и оркестрация стенда
tests/                  Интеграционные сценарии ресторана и финансового модуля
docs/                   Документация AI-агента и деплоя
```

## Требования

- Node.js 22.12+ (рекомендуется Node.js 24 LTS)
- npm 10+
- Встроенный PostgreSQL запускается автоматически. Отдельная установка PostgreSQL для `dev` не нужна.
- Redis (опционально в development; обязателен для rate-limit в production)

## Быстрый локальный запуск

Выполните команды в каталоге `uzbite-restaurant`.

```bash
npm install
npm run dev
```

При первом запуске `dev` создаёт локальный `.env`, запускает PostgreSQL на `55433`, генерирует Prisma Client при необходимости и применяет миграции. Следующие запуски используют сохранённую базу из `.local/postgres`.

Откройте кабинет, нажмите «Создать аккаунт» и укажите название ресторана. Затем сохраните адрес и точку входа, контакт поддержки, график, способ оплаты и добавьте доступное блюдо. В совместном режиме филиал появится в каталоге после первого открытия смены. [Кабинет ресторана](http://localhost:8082/) · [Проверка API](http://127.0.0.1:8181/api/health)

В «Настройки → Команда» владелец может пригласить сотрудника по одноразовому коду. ИИ-помощник находится в боковом меню. Он отвечает на русском и узбекском по данным филиала и готовит черновики.

`npm run start:all` запускает кабинет в отдельном окне Windows. Параметр `PORT` в `.env` задаёт порт локального API для интерфейса и Electron.

В общем репозитории команда `npm run dev:all` из корня запускает [кабинет](http://localhost:8092/) и [витрину покупателя](http://localhost:8090/) с одной локальной базой. Так же работает [Start-UzBite-All.cmd](Start-UzBite-All.cmd). Проверку заказов и Socket.IO запускает `npm run dev:all -- --check` из корня.

Карта использует `VITE_YANDEX_MAPS_API_KEY` из окружения или из `.env` кабинета. В общем репозитории кабинет также может использовать ключ из `apps/frontend/.env`. Для совместного и отдельного запуска через `localhost` добавьте `localhost` в ограничение HTTP Referer без схемы и порта. [Настройки доступа Яндекс Карт](https://yandex.ru/maps-api/docs/js-api/limit.html)

## Команды

| Команда | Назначение |
| --- | --- |
| `npm run dev` | Подготовка локальной базы, запуск Backend API (8181) и кабинета (8082) |
| `npm run start:all` | Проверка окружения, БД, сборка и запуск Backend + Electron-окна UzBite Business |
| `npm run dev:server` | Локальный PostgreSQL и Backend API после подготовки базы |
| `npm run dev:api` | Только Backend API (при уже запущенной БД) |
| `npm run dev:desktop` | Vite dev-сервер UzBite Business (8082) |
| `npm run desktop` | Запуск Electron-окна UzBite Business |
| `npm run build` | Production-сборка всех workspaces (`backend`, `desktop`, `shared`, `finance-mcp`) |
| `npm run typecheck` | Проверка TypeScript во всех workspaces |
| `npm run lint` | Проверка ESLint |
| `npm test` | Серверные модульные тесты финансовой аналитики и AI-агента |
| `npm run test:integration` | Интеграционные тесты кабинета на запущенной PostgreSQL с применёнными миграциями |
| `npm run test:integration:legacy` | Проверка прежнего финансового модуля в тестовой базе с данными из `db:seed` |
| `npm run db:generate` | Генерация Prisma Client |
| `npm run db:migrate` | Применение миграций Prisma |
| `npm run db:seed` | Тестовые данные прежнего финансового модуля для отдельной тестовой базы |

## Документация

- [docs/AI_AGENT.md](docs/AI_AGENT.md) — архитектура AI-контроллера, Points 24/25/26, геоаналитика и MCP
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — развёртывание на production-сервер
- [packages/finance-mcp/README.md](packages/finance-mcp/README.md) — подключение MCP-сервера `@uzbite/finance-mcp`
