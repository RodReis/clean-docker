# Versões e Registro de Bugs/Fixes

> Controle de versão e de correções do Limpador WSL & Docker. Versionamento [SemVer](https://semver.org/lang/pt-BR/): `MAIOR.MENOR.CORREÇÃO`.
> Produto e requisitos: [PRD.md](./PRD.md).

**Regra entre os dois documentos:** toda mudança, versão e correção é registrada **aqui**. O PRD fica sempre limpo: descreve o produto como ele é e só recebe inclusões.

## Como usar este documento

**Nova versão**
1. Adicione uma seção `## [x.y.z] - AAAA-MM-DD` no topo do histórico (abaixo de "Não lançado").
2. Agrupe por: **Adicionado**, **Alterado**, **Corrigido**, **Removido**.
3. Atualize `version` em `package.json` e gere o `.exe` com `npm run dist`.
4. Crie a tag `vx.y.z` e uma Release no GitHub com o `Limpador.exe` anexado.

**Novo bug**
1. Registre na tabela de bugs com o próximo ID (`BUG-NNN`), status `Aberto`.
2. Ao corrigir: preencha causa, correção e a versão, e mude o status para `Corrigido`.
3. Cite o ID na seção **Corrigido** da versão.

| Status | Significado |
| :--- | :--- |
| Aberto | Reproduzido, ainda sem correção |
| Em andamento | Alguém está corrigindo |
| Corrigido | Corrigido e verificado, na versão indicada |
| Conhecido | Limitação aceita, documentada |

---

## Não lançado

- _(nada ainda)_

---

## Histórico de versões

### [1.0.1] - 2026-12-05

**Adicionado**
- `README.md` com visão geral, instalação, setup de desenvolvimento e captura de tela (`docs/tela.png`).

**Alterado**
- Itens com várias pastas (Temporários do Windows, Temporários de CLIs de IA, VS Code) agora listam **cada pasta verificada** com o tamanho, ou "vazia" / "não encontrada". Em Temp, mostra quanto é apagável e quanto há no total (ex.: "75 MB apagáveis de 608 MB"). Quando há muitas pastas ausentes, elas viram uma linha só.
- Temporários do Windows passou a incluir também `%WINDIR%\Temp`.
- Documentação: o PRD passou a descrever só o estado atual do produto (sem versões nem histórico de mudanças); o histórico fica neste documento.

**Corrigido**
- BUG-010.

### [1.0.0] - 2026-12-05

Primeira versão publicada.

**Adicionado**
- App desktop portátil (`Limpador.exe`, Electron) para listar e remover caches, imagens e temporários de Windows, WSL e Docker.
- 18 itens em 4 abas (Windows, WSL, Docker, Sistema e discos), cada um com descrição, local, tamanho e botão de ação.
- Verificação ao abrir com tela de carregamento (o que, onde, porcentagem, etapas) e botão **Verificar**.
- **Excluir selecionados** com o diálogo "Tem certeza da exclusão?".
- Toasts de sucesso, info, aviso e erro, com tempo, pausa ao passar o mouse e botão de fechar.
- Painel de registro (log) recolhível.
- Compactação de discos virtuais (`fstrim` + `diskpart compact vdisk`), `hiberfil.sys` e `pagefile.sys` com elevação (UAC).
- Descoberta automática de caminhos (variáveis de ambiente, registro do WSL, locais padrão do Docker Desktop), para funcionar em qualquer máquina Windows.
- Proteções: aborta se há processos em uso (WSL e uv), preserva `_npx`, `Temp\claude`, `Temp\opencode`, só apaga `Temp` com mais de 2 dias.
- Design system "Vibrante & Moderna" e ícone do app.
- `LICENSE` de uso não comercial, `docs/PRD.md` e este documento.

**Corrigido** (detalhes na tabela abaixo)
- BUG-001 a BUG-009.

---

## Registro de bugs e fixes

| ID | Status | Versão | Resumo |
| :--- | :--- | :--- | :--- |
| BUG-001 | Corrigido | 1.0.0 | Limpar o cache do uv falhava após 60 s com "Cache is currently in-use" |
| BUG-002 | Corrigido | 1.0.0 | A tela perdia o topo ao selecionar/deselecionar itens |
| BUG-003 | Corrigido | 1.0.0 | `pagefile.sys` aparecia como inexistente |
| BUG-004 | Corrigido | 1.0.0 | Docker aparecia como "não instalado" fora do PATH |
| BUG-005 | Corrigido | 1.0.0 | Mensagem "Vazio" não aparecia em cinza (CSP bloqueou `style` inline) |
| BUG-006 | Corrigido | 1.0.0 | `wsl.exe` quebrava scripts em caminhos com espaço no nome do usuário |
| BUG-007 | Corrigido | 1.0.0 | Aviso de depreciação `DEP0190` (`shell: true` com argumentos) |
| BUG-008 | Corrigido | 1.0.0 | O diálogo de confirmação podia considerar Esc como "Confirmar" |
| BUG-009 | Corrigido | 1.0.0 | Mensagem de ajuda do WSL lida como se fosse nome de distribuição |
| BUG-010 | Corrigido | 1.0.1 | Não dava para ver o conteúdo das pastas temporárias (Temp mostrava 75 MB de 3,5 GB; pastas inexistentes sumiam) |
| LIM-001 | Conhecido | 1.0.0 | `.exe` não é assinado: o SmartScreen pode avisar na primeira execução |
| LIM-002 | Conhecido | 1.0.0 | Testado em uma única máquina (Windows 11, WSL Ubuntu, Docker Desktop) |
| LIM-003 | Conhecido | 1.0.0 | Itens "Admin" não funcionam sem uma conta de administrador |
| LIM-004 | Conhecido | 1.0.0 | Após `npm install`, o binário do Electron pode não ser baixado: rode `node node_modules/electron/install.js` |
| LIM-005 | Conhecido | 1.0.0 | Se o `Limpador.exe` portátil for encerrado à força (Gerenciador de Tarefas, `Stop-Process`), sobram pastas `ns*.tmp` e `3N*` em `%TEMP%` (cerca de 820 MB por execução). Elas só são limpas pelo próprio app depois de 2 dias. Fechar a janela normalmente não deixa sobras. |

### Detalhes

#### BUG-001: cache do uv bloqueado
- **Sintoma:** ao clicar em Limpar no cache do uv, o app esperava 60 s e mostrava o erro bruto do uv.
- **Causa:** servidores MCP iniciados com `uvx` (ex.: `mcp-for-blender`, `chroma-mcp`) rodavam de dentro do próprio cache e seguravam o bloqueio. Apagar o cache os quebraria.
- **Correção:** antes de limpar, o app lista processos do uv e processos executando do cache; se houver, recusa em menos de 1 s com aviso amarelo nomeando quem usa. Espera do uv reduzida de 60 s para 10 s e erro de bloqueio traduzido.
- **Arquivos:** `src/catalog.js` (`processesUsing`, `describeBusy`, item `win-uv`).

#### BUG-002: tela perdia o topo
- **Sintoma:** depois de selecionar e deselecionar itens, o cabeçalho e os cartões subiam e sobrava espaço vazio embaixo.
- **Causa:** o `<input>` invisível do checkbox era `position: absolute` sem ancestral posicionado. Ao receber foco, o Chromium rolava o documento inteiro (222 px na reprodução) para mostrá-lo.
- **Correção:** o checkbox agora é `position: relative` e o input ocupa só a própria área; `html` e `body` usam `overflow: clip`, o que impede qualquer rolagem do documento.
- **Arquivos:** `renderer/styles.css`.

#### BUG-003: pagefile inexistente
- **Sintoma:** `pagefile.sys` aparecia como "Sem arquivo de paginação", mas o arquivo existe.
- **Causa:** `Get-Item` no Windows PowerShell 5.1 sem administrador não consegue ler o arquivo.
- **Correção:** se o tamanho não vier do arquivo, usa `Win32_PageFileUsage` (CIM).
- **Arquivos:** `src/catalog.js` (`sysFiles`).

#### BUG-004: Docker "não instalado"
- **Sintoma:** com o Docker Desktop instalado por usuário, o app dizia que o Docker não estava instalado quando `docker` não estava no PATH.
- **Causa:** o fallback só olhava `Program Files`; a instalação por usuário fica em `%LOCALAPPDATA%\Programs\DockerDesktop`.
- **Correção:** fallback com os dois locais. A mensagem diferencia "não instalado" de "não está em execução".
- **Arquivos:** `src/catalog.js` (`docker`).

#### BUG-005: "Vazio" sem estilo
- **Causa:** a CSP (`style-src 'self'`) bloqueia o atributo `style` inline.
- **Correção:** classe CSS `.msg.muted`.
- **Arquivos:** `renderer/app.js`, `renderer/styles.css`.

#### BUG-006: caminhos com espaço no WSL
- **Causa:** o `wsl.exe` não preserva aspas e espaços nos argumentos; a conversão do caminho com `wslpath` falhava.
- **Correção:** o script vai por stdin para um arquivo em `/tmp` na distro, sem depender de caminhos do Windows.
- **Arquivos:** `src/sys.js` (`wsl`).

#### BUG-007: aviso `DEP0190`
- **Causa:** `spawn` com `shell: true` e argumentos para chamar `npm`.
- **Correção:** `cmd.exe /d /c npm …` sem `shell: true`.
- **Arquivos:** `src/catalog.js` (`npmCacheDir`).

#### BUG-008: Esc confirmava
- **Causa:** `dialog.returnValue` mantinha `ok` da vez anterior, e fechar com Esc não o redefinia.
- **Correção:** `returnValue = ''` antes de abrir o diálogo.
- **Arquivos:** `renderer/app.js` (`confirmDialog`).

#### BUG-009: ajuda do WSL como distro
- **Causa:** sem distribuições, `wsl -l -q` imprime uma mensagem de ajuda, e cada linha virava um "nome de distro".
- **Correção:** ignora a saída se o código de retorno não for 0 e aceita só nomes sem espaço.
- **Arquivos:** `src/catalog.js` (`listDistros`).

#### BUG-010: pastas temporárias sem visibilidade
- **Sintoma:** em "Temporários do Windows" aparecia só 75 MB, embora a pasta Temp tivesse 3,5 GB, e pastas inexistentes (`.claude\tmp`, `tmp`) sumiam da lista sem aviso, parecendo que o app não as verificava.
- **Causa:** o app só considera itens de Temp com mais de 2 dias (regra herdada do script original) e a linha mostrava apenas o total apagável. Pastas ausentes eram omitidas do detalhe.
- **Correção:** cada pasta verificada é listada com seu tamanho, "vazia" ou "não encontrada"; Temp mostra "X apagáveis de Y". Incluído `%WINDIR%\Temp`.
- **Arquivos:** `src/catalog.js` (`dirItem`), `renderer/app.js` (`breakdownHtml`), `renderer/styles.css`.

---

## Modelo para novas entradas

```markdown
| BUG-010 | Aberto | - | Resumo curto |

#### BUG-010: título
- **Sintoma:**
- **Como reproduzir:**
- **Causa:**
- **Correção:**
- **Arquivos:**
```
