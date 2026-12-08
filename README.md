# Chat Assistant Bot

Telegram-бот для автоматической документации рабочих чатов. Подводит итоги обсуждений, выделяя решения, задачи и зоны неопределённости.

## Возможности

- Автоматические саммари каждые 2 часа (настраивается)
- Принудительное создание саммари по команде
- Публикация итогов в чат или привязанный канал-архив
- Статистика чата, управление интервалом, передача прав
- AI-анализ через OpenRouter (GPT-4o-mini, Claude, Gemini и др.)

## Команды

Все команды вызываются через упоминание бота в групповом чате:

| Команда | Описание |
|---------|----------|
| `@bot help` | Справка |
| `@bot summary` | Последние итоги |
| `@bot summary now` | Принудительно создать итоги |
| `@bot summary YYYY-MM-DD` | Итоги за дату |
| `@bot summary list` | Список итогов за 30 дней |
| `@bot stats` | Статистика чата |
| `@bot interval N` | Интервал авто-итогов в минутах (30–1440) |
| `@bot setchannel ID` | Привязать канал-архив |
| `@bot removechannel` | Отвязать канал |
| `@bot setadmin` | Передать роль ответственного (ответом на сообщение) |
| `@bot threads` | Список тредов (проектов) чата |
| `@bot thread Название` | Создать тред; `@bot thread Название — описание` — с описанием |
| `@bot thread rename Старое -> Новое` | Переименовать тред |
| `@bot thread archive Название` | Убрать тред в архив (только ответственный) |

Треды создаются только командой. В каждом чате есть системный тред «Общее», его нельзя переименовать или убрать в архив. Команды тредов работают и по-русски: `тред`, `треды`, `переименовать`, `архив`.

## Предварительная настройка

### 1. Создать бота в Telegram

1. Написать [@BotFather](https://t.me/BotFather) → `/newbot`
2. Сохранить токен бота
3. `/setprivacy` → выбрать бота → `Disable` (чтобы бот видел все сообщения группы)

### 2. Получить ключ OpenRouter

1. Зарегистрироваться на [openrouter.ai](https://openrouter.ai)
2. Создать API key в разделе Keys

### 3. Настроить переменные окружения

```bash
cp .env.example .env
```

Заполнить `.env`:

```
BOT_TOKEN=<токен от BotFather>
OPEN_ROUTER_KEY=<ключ OpenRouter>
MONGODB_URI=mongodb://localhost:27017/chat-assistant
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=openai/gpt-4o-mini
LOG_LEVEL=info
```

## Запуск

### Docker Compose (рекомендуется)

```bash
docker compose up -d --build
```

Поднимает бота и MongoDB. База доступна только внутри Docker-сети.

Логи:

```bash
docker compose logs bot -f
```

Остановка:

```bash
docker compose down
```

### Локально (для разработки)

Требуется MongoDB на `localhost:27017`.

```bash
npm install
npm run dev
```

## Деплой на GCP (Compute Engine)

Текущий прод: проект `project-1e9927c5-e66f-4645-86b` («My First Project»), VM `chat-assistant`, зона `us-central1-a`.

```bash
export CLOUDSDK_CORE_PROJECT=project-1e9927c5-e66f-4645-86b
export CLOUDSDK_COMPUTE_ZONE=us-central1-a
```

### 1. Создать VM

```bash
gcloud compute instances create chat-assistant \
  --machine-type=e2-micro \
  --image-family=ubuntu-2404-lts-amd64 \
  --image-project=ubuntu-os-cloud \
  --boot-disk-size=30GB \
  --boot-disk-type=pd-standard \
  --tags=chat-assistant
```

`e2-micro` и `pd-standard` до 30 ГБ входят в Always Free **только** в регионах
`us-central1`, `us-west1` и `us-east1`. В европейских регионах VM платная (~$7–8/мес).
Входящие порты открывать не нужно: бот работает в режиме polling.

### 2. Подключиться к VM

```bash
gcloud compute ssh chat-assistant
```

### 3. Swap и Docker

У `e2-micro` меньше 1 ГБ RAM, поэтому для бота и MongoDB нужен swap:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
sudo apt update && sudo apt install -y docker.io docker-compose-v2
sudo usermod -aG docker $USER
```

Перелогиниться (выйти и зайти заново):

```bash
exit
gcloud compute ssh chat-assistant
```

### 4. Загрузить проект

**Вариант A — через git:**

```bash
git clone <url-репозитория> ~/chat-assistant
cd ~/chat-assistant
```

**Вариант B — архивом с локальной машины:**

```bash
git archive --format=tar.gz -o /tmp/bot.tgz HEAD
gcloud compute scp /tmp/bot.tgz chat-assistant:~/bot.tgz
gcloud compute ssh chat-assistant --command='mkdir -p ~/chat-assistant && tar xzf ~/bot.tgz -C ~/chat-assistant && rm ~/bot.tgz'
```

### 5. Настроить .env на сервере

```bash
cd ~/chat-assistant
cp .env.example .env
chmod 600 .env
nano .env
```

`MONGODB_URI` в `.env` ни на что не влияет: `docker-compose.yml` задаёт его сам
(`mongodb://mongo:27017/chat-assistant`). Данные MongoDB лежат в volume `mongo_data` на диске VM.

### 6. Запустить

```bash
docker compose up -d --build
```

### 7. Проверить

```bash
docker compose logs bot -f
```

Должно появиться:

```
MongoDB connected
Bot started (polling mode)
Starting summary scheduler (every 10 minutes)
```

### Обновление на сервере

```bash
cd ~/chat-assistant
git pull                          # или заново загрузить архив (вариант B)
docker compose up -d --build      # пересоберёт только изменённые файлы
```

## Структура проекта

```
src/
├── index.js                  # Точка входа
├── config.js                 # Переменные окружения и константы
├── bot/
│   ├── index.js              # Фабрика бота (Telegraf)
│   ├── handlers/
│   │   ├── commands.js       # Обработка команд (@bot ...)
│   │   ├── events.js         # Вход/выход бота из чата
│   │   └── messages.js       # Сохранение сообщений
│   └── middleware/
│       ├── accessControl.js  # Проверка прав
│       └── ensureChat.js     # Авторегистрация чата
├── services/
│   ├── channel.js            # Управление каналом-архивом
│   ├── openai.js             # OpenRouter/LLM клиент
│   ├── scheduler.js          # Cron-планировщик саммари
│   └── summary.js            # Создание саммари
├── models/
│   ├── Chat.js               # Схема чата
│   ├── Message.js            # Схема сообщения (TTL 60 дней)
│   └── Summary.js            # Схема саммари
└── utils/
    ├── formatters.js          # Форматирование текста
    ├── logger.js              # Pino логгер
    └── retry.js               # Retry с экспоненциальной задержкой
```

## Стек

- **Node.js 22** + Telegraf
- **MongoDB 7** + Mongoose
- **OpenRouter** (OpenAI SDK-совместимый)
- **node-cron** — планировщик
- **pino** — логирование
