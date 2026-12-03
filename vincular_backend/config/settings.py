import os
import sys
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def env(nome, padrao=None):
    return os.environ.get(nome, padrao)


def env_lista(nome, padrao=""):
    return [item.strip() for item in env(nome, padrao).split(",") if item.strip()]


DEBUG = env("DJANGO_DEBUG", "0") == "1"

SECRET_KEY = env("DJANGO_SECRET_KEY")
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "dev-inseguro-troque-em-producao"
    else:
        raise ImproperlyConfigured("Defina a variável DJANGO_SECRET_KEY.")

ALLOWED_HOSTS = env_lista("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
CORS_ALLOWED_ORIGINS = env_lista("DJANGO_CORS_ORIGINS")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "corsheaders",
    "rest_framework",
    "django_filters",
    "core",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": env("DB_NAME", "vincular"),
        "USER": env("DB_USER", "vincular"),
        "PASSWORD": env("DB_PASSWORD", "vincular"),
        "HOST": env("DB_HOST", "localhost"),
        "PORT": env("DB_PORT", "5432"),
        # Cada requisição roda em uma transação: a auditoria identifica o usuário
        # por variável de sessão local à transação e a importação é "tudo ou nada".
        "ATOMIC_REQUESTS": True,
    }
}

AUTH_USER_MODEL = "core.Usuario"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
]

LANGUAGE_CODE = "pt-br"
TIME_ZONE = "America/Fortaleza"
USE_I18N = True
USE_TZ = True

MEDIA_URL = "/media/"
MEDIA_ROOT = Path(env("DJANGO_MEDIA_ROOT", str(BASE_DIR / "media")))
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# Fotos: até 5 MB (o arquivo inteiro é conferido como imagem pelo Pillow).
TAMANHO_MAXIMO_FOTO = 5 * 1024 * 1024
DATA_UPLOAD_MAX_MEMORY_SIZE = 20 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024

# Sessões: expiram depois de um tempo sem uso e, de qualquer forma, após um prazo máximo.
SESSAO_INATIVIDADE_HORAS = int(env("SESSAO_INATIVIDADE_HORAS", "8"))
SESSAO_DURACAO_MAXIMA_DIAS = int(env("SESSAO_DURACAO_MAXIMA_DIAS", "7"))

# Cache no próprio Postgres: os limites de tentativa de login valem para todos os
# processos do servidor (a tabela é criada pela migração 0006).
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "cache_django",
    }
}

# ------------------------------------------------------------------ produção (HTTPS)
# Atrás do nginx (docker-compose.prod.yml), que repassa o cabeçalho X-Forwarded-Proto.
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = env("DJANGO_SSL_REDIRECT", "1") == "1"
    SECURE_HSTS_SECONDS = int(env("DJANGO_HSTS_SECONDS", "31536000"))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = env("DJANGO_HSTS_SUBDOMAINS", "0") == "1"
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_REDIRECT_EXEMPT = [r"^api/saude/$"]  # verificação de saúde interna, sem HTTPS
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"
CSRF_TRUSTED_ORIGINS = env_lista("DJANGO_CSRF_ORIGINS")
# A API não usa cookies (o login vai no cabeçalho Authorization), então CSRF não se aplica;
# HSTS em subdomínios (DJANGO_HSTS_SUBDOMAINS) e a lista de pré-carregamento são escolhas de quem cuida do domínio.
SILENCED_SYSTEM_CHECKS = ["security.W003", "security.W005", "security.W021"]

# ------------------------------------------------------------------ logs
# Tudo vai para a saída padrão (o Docker guarda e gira os logs). Erros 500 aparecem com o traceback.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "simples": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"},
    },
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "simples"},
    },
    "root": {"handlers": ["console"], "level": env("DJANGO_LOG_LEVEL", "INFO")},
    "loggers": {
        # Nos testes, os 400/403 esperados não poluem a saída.
        "django.request": {"handlers": ["console"], "level": "ERROR" if "test" in sys.argv else "WARNING",
                           "propagate": False},
        "django.db.backends": {"level": "WARNING"},
    },
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["core.autenticacao.SessaoAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PAGINATION_CLASS": "core.paginacao.PaginacaoPadrao",
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "EXCEPTION_HANDLER": "core.errors.tratar_excecoes",
    # Login: no máximo 10 tentativas por minuto por endereço e 20 por hora para o mesmo acesso.
    "DEFAULT_THROTTLE_RATES": {
        "login_ip": env("LIMITE_LOGIN_IP", "10/min"),
        "login_conta": env("LIMITE_LOGIN_CONTA", "20/hour"),
    },
    # Quantos proxies (nginx) há na frente: o IP real vem do X-Forwarded-For.
    "NUM_PROXIES": int(env("DJANGO_NUM_PROXIES", "0")) or None,
}
