from django.urls import include, path

# As fotos das crianças NÃO são servidas como arquivos públicos (nem em desenvolvimento):
# saem só por /api/criancas/<id>/foto/, para quem está logado e pode ver a criança.
urlpatterns = [
    path("api/", include("core.urls")),
]
