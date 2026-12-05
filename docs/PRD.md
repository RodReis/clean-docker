# PRD: Limpador WSL & Docker

> Documento vivo. Atualize sempre que uma decisão de produto mudar. O histórico de versões e de bugs fica em [CHANGELOG.md](./CHANGELOG.md).

| Campo | Valor |
| :--- | :--- |
| Produto | Limpador WSL & Docker (`Limpador.exe`) |
| Versão atual | 1.0.1 |
| Autor | Rodrigo Reis (RodReis) |
| Plataforma | Windows 10/11 (x64), app desktop portátil |
| Stack | Electron, HTML/CSS/JS puro (sem framework e sem etapa de build de front) |
| Repositório | https://github.com/RodReis/clean-docker |
| Licença | Uso não comercial (ver [LICENSE](../LICENSE)) |
| Status | Em uso. Versão 1.0.1 publicada. |

---

## 1. Problema

Quem desenvolve no Windows com WSL, Docker e Podman acumula dezenas de GB em caches, imagens, navegadores de automação, artefatos de compilação e temporários. Limpar isso exige rodar, a cada fase de projeto, uma sequência manual de comandos em PowerShell e dentro do WSL, lembrar o que é seguro apagar, e ainda compactar os discos virtuais (`.vhdx`), o único passo que devolve o espaço ao disco do Windows.

O processo era feito com scripts soltos (`clean-after-phase.ps1`, `clean-wsl.sh`, `wsl-group-a.sh`), amarrados à máquina e aos projetos do autor.

## 2. Objetivos

1. **Listar** tudo o que pode ser limpo, com **descrição**, **local** e **tamanho**.
2. **Remover/apagar** cada item por um botão, ou vários de uma vez, sempre com confirmação.
3. Funcionar em **qualquer máquina Windows**, descobrindo os caminhos sozinho.
4. Ser **simples e moderno**, no design system "Vibrante & Moderna" (cinza-frio, azul-marinho, coral).
5. Ser **seguro por padrão**: não apagar nada em uso e deixar claro o que é irreversível.

### Fora de escopo (por enquanto)

- Instalador (`.msi`/`.exe` setup), auto-update e assinatura de código.
- macOS e Linux.
- Limpeza de navegadores, lixeira, `WinSxS`, Windows Update, pontos de restauração.
- Agendamento automático de limpezas.
- Gerenciar containers, imagens e volumes individualmente (o app só faz limpezas em lote).

## 3. Público-alvo

Desenvolvedores no Windows que usam WSL2, Docker Desktop, Podman, Node, Python/uv, Rust e ferramentas de automação. Conhecimento técnico básico: entende o que é cache, imagem e volume.

## 4. Requisitos funcionais

### 4.1 Verificação (medição)
| ID | Requisito |
| :--- | :--- |
| RF-01 | Ao abrir o app, medir o tamanho de cada item (sem apagar nada). |
| RF-02 | Mostrar tela de carregamento com: o que está sendo medido, onde, porcentagem, contagem e lista de etapas. |
| RF-03 | Botão **Verificar** repete a medição. |
| RF-04 | Itens ausentes aparecem como "Não encontrado nesta máquina"; itens vazios, como "Vazio". Ambos ficam desabilitados. |
| RF-06 | Itens com várias pastas listam cada pasta verificada com o tamanho, "vazia" ou "não encontrada". Em Temp, mostra "X apagáveis de Y". |
| RF-05 | Mostrar o espaço livre do disco do sistema e quanto é recuperável com segurança. |

### 4.2 Exclusão
| ID | Requisito |
| :--- | :--- |
| RF-10 | Cada item tem um botão de ação (Limpar, Remover, Apagar, Desativar, Compactar). |
| RF-11 | **Excluir selecionados** executa vários itens em sequência, **sempre** com o diálogo "Tem certeza da exclusão?". |
| RF-12 | A seleção vale entre abas. "Selecionar seguros" age só na aba atual. |
| RF-13 | Itens de risco médio/alto e itens que exigem administrador pedem confirmação também no botão individual. |
| RF-14 | Depois de cada item, medir de novo e mostrar quanto foi liberado. |
| RF-15 | Compactar discos virtuais roda por último e exige administrador (UAC). |

### 4.3 Interface
| ID | Requisito |
| :--- | :--- |
| RF-20 | Quatro abas: Windows, WSL, Docker, Sistema e discos. Cada uma mostra tamanho recuperável e contador de selecionados. |
| RF-21 | Seletor de distribuição WSL dentro da aba WSL. |
| RF-22 | Toasts de **sucesso, info, aviso e erro**, com ícone, barra de tempo, pausa ao passar o mouse e botão de fechar. |
| RF-23 | Painel de registro (log) recolhível com a saída dos comandos. |
| RF-24 | Acessibilidade básica: foco visível, abas por teclado (setas, Home, End), `aria-live` nos avisos. |

## 5. Catálogo de itens

| Aba | Item | O que faz | Risco |
| :--- | :--- | :--- | :--- |
| Windows | Cache do uv | `uv cache clean` (recusa se há processos usando o cache) | Seguro |
| Windows | Playwright e Puppeteer | Remove os navegadores baixados | Seguro |
| Windows | Cache do npm | Remove `_cacache` (preserva `_npx`) | Seguro |
| Windows | VS Code: Crashpad e VSIX | Remove relatórios de falha e VSIX em cache (Code, Insiders, VSCodium) | Seguro |
| Windows | Temporários do Windows | Remove itens de `%TEMP%` e `%WINDIR%\Temp` com mais de 2 dias (preserva `claude` e `opencode`) | Seguro |
| Windows | Temporários de CLIs de IA | `tmp`/`cache` de `.gemini`, `.codex`, `.claude` | Seguro |
| WSL | Imagens do Podman | Remove containers de build esquecidos e `image prune --all` | Seguro |
| WSL | Cache do uv | Remove `~/.cache/uv` (aborta se algum venv aponta para ele) | Seguro |
| WSL | Playwright e Puppeteer | Remove os navegadores baixados no WSL | Seguro |
| WSL | Cache do npm | Remove `~/.npm/_cacache` | Seguro |
| WSL | Pastas `target` do Cargo | Remove `target` reconhecidos pela assinatura do `CACHEDIR.TAG` | Seguro |
| Docker | Cache de build | `docker builder prune` | Seguro |
| Docker | Imagens órfãs | `docker image prune` (só dangling) | Seguro |
| Docker | Containers parados | `docker container prune` | Atenção |
| Docker | Volumes sem uso | `docker volume prune --all` (perde dados) | Perigoso |
| Sistema | `hiberfil.sys` | `powercfg /h off` (admin). Desliga a Inicialização Rápida. | Atenção |
| Sistema | `pagefile.sys` | Remove a memória virtual (admin, exige reiniciar) | Perigoso |
| Sistema | Compactar VHDX | `fstrim`, para Docker e WSL, `diskpart compact vdisk` (admin) | Atenção |

Itens "Seguro" vêm marcados por padrão; "Atenção" e "Perigoso" vêm desmarcados.

## 6. Regras de segurança

1. **Nunca apagar em uso.** No WSL, o app aborta se houver `cargo`, `rustc`, `podman`, `buildah`, `uv` ou `npm` rodando. No Windows, o cache do uv é recusado se há processos do uv ou rodando de dentro dele (ex.: servidores MCP via `uvx`).
2. **Confirmação sempre** em exclusão em lote. Itens perigosos deixam o botão de confirmar vermelho.
3. **Medir não apaga.** A verificação é somente leitura.
4. **Melhor esforço em arquivos bloqueados.** Arquivos em uso são ignorados e informados num aviso, sem interromper o resto.
5. **Sem rede.** O app não envia dados a lugar nenhum.
6. **Elevação sob demanda.** Só os 3 itens de sistema pedem UAC, e cada um mostra a etiqueta "Admin".

## 7. Requisitos não funcionais

| ID | Requisito |
| :--- | :--- |
| RNF-01 | **Portabilidade:** descobrir caminhos por variáveis de ambiente, registro do WSL e locais padrão. Funcionar com nome de usuário com espaço, acento ou apóstrofo. |
| RNF-02 | **Degradação graciosa:** sem WSL, sem Docker, sem uv, sem npm, o app abre e mostra mensagens claras. |
| RNF-03 | **Desempenho:** medição em poucos segundos (4 medições em paralelo). A interface nunca trava. |
| RNF-04 | **Segurança do Electron:** `contextIsolation`, `sandbox`, sem `nodeIntegration`, CSP restritiva (`default-src 'self'`). |
| RNF-05 | **Distribuição:** um único `Limpador.exe` portátil (~105 MB), sem instalação. |

## 8. Arquitetura

```
src/
  main.js      processo principal: janela, IPC (meta, scan, run), progresso
  preload.js   ponte segura (contextBridge) entre main e interface
  catalog.js   catálogo de itens: scan() e clean() de cada um
  sys.js       helpers: run, ps, wsl, elevated, medir pastas, apagar, formatar
renderer/
  index.html   estrutura (KPIs, abas, lista, rodapé, diálogo, toasts, carregamento)
  styles.css   design system "Vibrante & Moderna"
  app.js       estado, renderização, eventos
build/
  icon.png, icon.ico, make_icon.py   ícone do app
```

Decisões técnicas:

- **Cada item** é um objeto `{ id, group, title, description, risk, action, where, scan(ctx), clean(ctx, log) }`. Adicionar um item novo = adicionar um objeto ao catálogo.
- **WSL:** o script é enviado por stdin para um arquivo em `/tmp` dentro da distro e executado com `bash -l`. Evita o problema de aspas e espaços do `wsl.exe`.
- **Medições compartilhadas** (`ctx.memo`): uma única chamada ao WSL mede todos os itens WSL.
- **Elevação:** script `.ps1` temporário executado com `Start-Process -Verb RunAs`; a saída volta por arquivo de log.
- **Cargo:** `find` por `CACHEDIR.TAG` com a assinatura oficial do Cargo, até 5 níveis, ignorando `node_modules`, `.git`, `.cargo`, `.rustup`.
- **VHDX:** descobertos pelo registro do WSL (`Lxss`) e pelas distros `docker-desktop*`.

## 9. Design

Segue o design system "Vibrante & Moderna" (regra 60-30-10): fundo `#F1F5F9`, cartões brancos de 16px, texto azul-marinho `#0F172A`, destaque coral `#F43F5E` (texto azul-marinho sobre o coral). Um único botão primário por tela ("Excluir selecionados"). Cores semânticas para sucesso, aviso, erro e info. Fonte Inter, com fallback para Segoe UI.

## 10. Build e distribuição

```bash
npm install
node node_modules/electron/install.js   # se o binário do Electron não for baixado
npm start                                # desenvolvimento
npm run dist                             # gera dist/Limpador.exe (portátil, x64)
```

O `.exe` não é assinado: o SmartScreen pode avisar na primeira execução ("Mais informações" > "Executar assim mesmo").

## 11. Riscos

| Risco | Impacto | Mitigação |
| :--- | :--- | :--- |
| Apagar algo que o usuário queria manter | Alto | Confirmação, seleção padrão só com itens seguros, trava de processos |
| Remover o `pagefile.sys` | Alto | Marcado como perigoso, desmarcado, explica como reverter |
| Volumes do Docker com dados | Alto | Marcado como perigoso, desmarcado |
| Layout dos discos do Docker Desktop mudar | Médio | Descoberta por registro e por busca de `.vhdx`, com vários locais |
| `.exe` sem assinatura | Baixo | Documentado; assinatura fica no backlog |
| Testado em uma única máquina | Médio | Ver backlog de testes |
| Encerrar o `.exe` portátil à força deixa ~820 MB em `%TEMP%` (`LIM-005`) | Baixo | Fechar a janela normalmente limpa tudo; as sobras saem sozinhas depois de 2 dias |

## 12. Backlog

- [ ] Testar em máquinas sem WSL, sem Docker e com Windows 10.
- [ ] Assinar o `.exe`.
- [x] README público com captura de tela (1.0.1).
- [ ] Atualizar `docs/tela.png` para mostrar a lista de pastas verificadas.
- [ ] Opção de definir o prazo dos temporários (hoje fixo em 2 dias).
- [ ] Opção de ignorar itens (lista de exclusões do usuário).
- [ ] Mostrar o espaço liberado acumulado (histórico).
- [ ] Idioma inglês.
- [ ] Teclas de atalho (Ctrl+R para verificar).
- [ ] Opção de fechar processos que bloqueiam a limpeza (com confirmação).
- [ ] Suporte a outros gerenciadores: pnpm store, Gradle, Maven, pip, Conda, NuGet.

## 13. Perguntas em aberto

- Vale oferecer um modo "simular" (dry run) que só lista o que seria apagado?
- O app deve lembrar a última seleção entre execuções?
- Publicar também em um gerenciador de pacotes (winget/Scoop)? Hoje a licença não comercial não impede, mas é preciso decidir.
