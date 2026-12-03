"""D1 e D2 já são os dois tempos do dia: a turma deixa de ter o campo "tempo".

Antes de apagar o campo, junta as turmas "1º tempo" e "2º tempo" de cada
sala + dia + horário + ano numa só (a de menor tempo), levando junto matrículas,
presenças e realocações. Quando a mesma criança aparece nas duas, fica um registro só.
"""
from django.db import migrations, models

JUNTAR_TURMAS = """
CREATE TEMP TABLE turma_fusao ON COMMIT DROP AS
SELECT t.id AS antiga, k.id AS nova
FROM turma t
JOIN LATERAL (
    SELECT id FROM turma k
    WHERE k.sala_id = t.sala_id AND k.letra = t.letra AND k.horario = t.horario AND k.ano = t.ano
    ORDER BY k.tempo, k.id
    LIMIT 1
) k ON TRUE
WHERE k.id <> t.id;

-- O gatilho de matrícula ainda é o antigo (com tempo); as regras não se aplicam à fusão.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_matricula_validar') THEN
        ALTER TABLE matricula DISABLE TRIGGER trg_matricula_validar;
    END IF;
END $$;

-- Matrículas: a mesma criança ativa nas duas turmas fica só com a da turma mantida.
DELETE FROM matricula m USING turma_fusao f
WHERE m.turma_id = f.antiga AND m.data_fim IS NULL
  AND EXISTS (SELECT 1 FROM matricula x
              WHERE x.turma_id = f.nova AND x.crianca_id = m.crianca_id AND x.data_fim IS NULL);
UPDATE matricula m SET turma_id = f.nova FROM turma_fusao f WHERE m.turma_id = f.antiga;

-- Confere agora as chaves estrangeiras pendentes: sem isso o gatilho não pode ser religado.
SET CONSTRAINTS ALL IMMEDIATE;

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_matricula_validar') THEN
        ALTER TABLE matricula ENABLE TRIGGER trg_matricula_validar;
    END IF;
END $$;

-- Presenças: a mesma criança no mesmo dia nas duas turmas fica com um registro só.
DELETE FROM presenca p USING turma_fusao f
WHERE p.turma_id = f.antiga
  AND EXISTS (SELECT 1 FROM presenca x
              WHERE x.turma_id = f.nova AND x.crianca_id = p.crianca_id AND x.data = p.data);
UPDATE presenca p SET turma_id = f.nova FROM turma_fusao f WHERE p.turma_id = f.antiga;

-- Realocações entre as duas turmas que viraram uma deixam de fazer sentido.
DELETE FROM realocacao r USING turma_fusao f
WHERE (r.turma_origem_id = f.antiga AND r.turma_destino_id = f.nova)
   OR (r.turma_origem_id = f.nova AND r.turma_destino_id = f.antiga);
DELETE FROM realocacao r USING turma_fusao f
WHERE r.turma_origem_id = f.antiga
  AND EXISTS (SELECT 1 FROM realocacao x
              WHERE x.turma_origem_id = f.nova AND x.crianca_id = r.crianca_id AND x.data = r.data);
UPDATE realocacao r SET turma_origem_id = f.nova FROM turma_fusao f WHERE r.turma_origem_id = f.antiga;
UPDATE realocacao r SET turma_destino_id = f.nova FROM turma_fusao f WHERE r.turma_destino_id = f.antiga;

-- Capacidade: a maior das duas, e nunca abaixo das matrículas ativas.
UPDATE turma k SET capacidade = GREATEST(k.capacidade, a.capacidade)
FROM turma_fusao f JOIN turma a ON a.id = f.antiga
WHERE k.id = f.nova;
UPDATE turma t SET capacidade = GREATEST(t.capacidade, (
    SELECT count(*) FROM matricula m WHERE m.turma_id = t.id AND m.data_fim IS NULL));

DELETE FROM turma t USING turma_fusao f WHERE t.id = f.antiga;
"""


def juntar_turmas(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(JUNTAR_TURMAS)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0002_campos_opcionais_crianca'),
    ]

    operations = [
        migrations.RunPython(juntar_turmas, migrations.RunPython.noop),
        migrations.AlterModelOptions(
            name='turma',
            options={'ordering': ['sala__nome', 'letra', 'horario']},
        ),
        migrations.RemoveConstraint(
            model_name='turma',
            name='uq_turma',
        ),
        migrations.RemoveConstraint(
            model_name='turma',
            name='ck_turma_tempo',
        ),
        migrations.RemoveField(
            model_name='turma',
            name='tempo',
        ),
        migrations.AlterField(
            model_name='turma',
            name='horario',
            field=models.CharField(choices=[('D1', 'D1 · 1º tempo (13:30–15:30)'), ('D2', 'D2 · 2º tempo (15:30–17:30)')], max_length=2),
        ),
        migrations.AddConstraint(
            model_name='turma',
            constraint=models.UniqueConstraint(fields=('sala', 'letra', 'horario', 'ano'), name='uq_turma'),
        ),
    ]
