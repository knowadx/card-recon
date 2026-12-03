-- Calendário de fechamento do mês (dono, 2026-12-03): passos com vencimento (dia do mês seguinte) e as marcações
-- dos passos manuais. Começa com a lista-rascunho aprovada por ele: 4 passos automáticos e 2 manuais.

-- CreateTable
CREATE TABLE "CloseStep" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "auto" TEXT,
    "info" TEXT,
    "dueDay" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CloseStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CloseTick" (
    "id" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CloseTick_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CloseStep_auto_key" ON "CloseStep"("auto");

-- CreateIndex
CREATE INDEX "CloseTick_companyId_month_idx" ON "CloseTick"("companyId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "CloseTick_stepId_companyId_month_key" ON "CloseTick"("stepId", "companyId", "month");

-- AddForeignKey
ALTER TABLE "CloseTick" ADD CONSTRAINT "CloseTick_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "CloseStep"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CloseTick" ADD CONSTRAINT "CloseTick_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CloseTick" ADD CONSTRAINT "CloseTick_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A lista-rascunho aprovada (dias do mês seguinte)
INSERT INTO "CloseStep" ("id", "name", "auto", "info", "dueDay", "position") VALUES
  ('passo_importacao',    'Importar todas as contas', 'importacao',    NULL,           3,  1),
  ('passo_codigos_meta',  'Meta: códigos Revolut',    'codigos_meta',  NULL,           3,  2),
  ('passo_pdfs_meta',     'Meta: faturas PDF',        'pdfs_meta',     NULL,           5,  3),
  ('passo_categorizacao', 'Categorizar tudo',         'categorizacao', NULL,           7,  4),
  ('passo_comprovantes',  'Comprovantes',             NULL,            'comprovantes', 10, 5),
  ('passo_contador',      'Enviar ao contador',       NULL,            NULL,           15, 6);
