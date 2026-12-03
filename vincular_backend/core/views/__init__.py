"""Views da API, separadas por assunto. Aqui só reexportamos para o urls.py."""
from .auditoria import AuditoriaViewSet
from .autenticacao import EuView, LoginView, LogoutView
from .base import saude
from .cadastros import (
    CriancaViewSet,
    DiaTurmaViewSet,
    MatriculaViewSet,
    RealocacaoViewSet,
    SalaViewSet,
    TurmaViewSet,
    UsuarioViewSet,
)
from .painel import BuscaAtivaView, ExportarRelatorioView, RelatorioPresencasView
from .planilhas import (
    ExportacaoCriancasView,
    ExportacaoPresencasView,
    ImportacaoCriancasView,
    ImportacaoMatriculasView,
    ModeloImportacaoCriancasView,
)
from .presenca import PresencaViewSet
from .registros import DiarioSalaViewSet, OcorrenciaViewSet

__all__ = [
    "AuditoriaViewSet", "BuscaAtivaView", "ExportarRelatorioView", "CriancaViewSet", "DiaTurmaViewSet", "DiarioSalaViewSet", "EuView",
    "ExportacaoCriancasView", "ExportacaoPresencasView", "ImportacaoCriancasView", "ImportacaoMatriculasView",
    "LoginView", "LogoutView", "MatriculaViewSet", "ModeloImportacaoCriancasView", "OcorrenciaViewSet",
    "PresencaViewSet", "RealocacaoViewSet", "RelatorioPresencasView", "SalaViewSet", "TurmaViewSet",
    "UsuarioViewSet", "saude",
]
