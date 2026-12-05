# Limpador WSL & Docker

App desktop para **listar, remover e apagar** caches, imagens e temporários de **Windows, WSL e Docker**, mostrando a descrição, o local e o tamanho de cada item, com um botão de ação em cada linha.

Feito para quem desenvolve no Windows com WSL, Docker e Podman e precisa repetir a mesma limpeza a cada fase de projeto, sem decorar comandos.

![Tela do Limpador WSL & Docker](docs/tela.png)

## Funcionalidades

- **Verificação ao abrir**, com tela de carregamento mostrando o que está sendo medido, onde e a porcentagem. Medir não apaga nada.
- **18 itens em 4 abas:** Windows, WSL, Docker e Sistema e discos.
- **Excluir selecionados** de uma vez, sempre com a confirmação "Tem certeza da exclusão?".
- **Funciona em qualquer máquina Windows:** descobre os caminhos sozinho (variáveis de ambiente, registro do WSL, locais padrão do Docker Desktop).
- **Transparência:** cada item lista as pastas verificadas, com o tamanho de cada uma, ou "vazia" / "não encontrada". Em Temp, mostra quanto é apagável e quanto há no total.
- **Trava de segurança:** não apaga o que está em uso (ex.: servidores MCP rodando de dentro do cache do uv).
- **Avisos** de sucesso, info, aviso e erro, com tempo e botão de fechar.
- **Compactação dos discos virtuais** (`.vhdx`), o passo que devolve o espaço ao disco do Windows.

## O que o app limpa

| Aba | Itens |
| :--- | :--- |
| **Windows** | Cache do uv · Playwright e Puppeteer · Cache do npm · Crashpad e VSIX do VS Code · Temporários (`%TEMP%` e `%WINDIR%\Temp`, mais de 2 dias) · Temporários de CLIs de IA (`.gemini`, `.codex`, `.claude`) |
| **WSL** | Imagens do Podman · Cache do uv · Playwright e Puppeteer · Cache do npm · Pastas `target` do Cargo |
| **Docker** | Cache de build · Imagens órfãs · Containers parados · Volumes sem uso |
| **Sistema e discos** | `hiberfil.sys` · `pagefile.sys` · Compactar discos virtuais (VHDX) |

Cada item é classificado como **Seguro**, **Atenção** ou **Perigoso**. Só os seguros vêm marcados por padrão. O catálogo completo, com o comando de cada um, está no [PRD](docs/PRD.md#5-catálogo-de-itens).

> [!WARNING]
> Apagar é **irreversível**. Itens *Perigosos* (volumes do Docker e `pagefile.sys`) podem causar perda de dados ou instabilidade. Leia a descrição antes de confirmar.

## Como usar

1. Baixe o `Limpador.exe` na [página de Releases](https://github.com/RodReis/clean-docker/releases/latest). Não precisa instalar.
2. Abra o arquivo e aguarde a verificação inicial.
3. Marque os itens (ou clique no botão da linha) e use **Excluir selecionados**.
4. Para devolver ao Windows o espaço liberado no WSL e no Docker, rode **Compactar discos virtuais** na aba *Sistema e discos*.
5. Use **Verificar** quando quiser medir tudo de novo.

> O `.exe` não é assinado, então o SmartScreen pode avisar na primeira execução. Clique em **Mais informações** e depois em **Executar assim mesmo**.

> Feche o app pela janela. Encerrá-lo à força pelo Gerenciador de Tarefas deixa cerca de 820 MB de arquivos temporários em `%TEMP%`.

> Os temporários do Windows só incluem arquivos com **mais de 2 dias**; itens de hoje são preservados para não derrubar programas abertos.

### Requisitos

- Windows 10 ou 11 (x64). Testado no Windows 11.
- WSL, Docker Desktop, Podman, uv e npm são **opcionais**: o que não existir na máquina aparece como indisponível.
- Compactar discos virtuais, `hiberfil.sys` e `pagefile.sys` pedem **permissão de administrador**.

## Desenvolvimento

Requisitos: [Node.js](https://nodejs.org/) (LTS) e npm.

```bash
git clone https://github.com/RodReis/clean-docker.git
cd clean-docker
npm install
node node_modules/electron/install.js   # só se o binário do Electron não for baixado
npm start
```

Gerar o executável portátil:

```bash
npm run dist    # saída: dist/Limpador.exe
```

O ícone é gerado por `build/make_icon.py` (Python + Pillow): `python build/make_icon.py`.

### Estrutura

```
src/        processo principal (main.js, preload.js), catálogo de itens (catalog.js) e helpers (sys.js)
renderer/   interface (index.html, styles.css, app.js)
build/      ícone do app
docs/       PRD, changelog e imagens
```

Para adicionar um item de limpeza, acrescente um objeto com `scan()` e `clean()` em `src/catalog.js`.

## Documentação

- [PRD](docs/PRD.md): produto, requisitos, arquitetura, riscos e backlog.
- [Changelog e bugs](docs/CHANGELOG.md): versões, correções e limitações conhecidas.

## Licença

Uso **não comercial**, para fins pessoais, educacionais ou internos. Vender, sublicenciar ou incluir em produtos pagos exige autorização por escrito do autor. Veja o arquivo [LICENSE](LICENSE).

O software é fornecido "como está", sem garantias. O autor não se responsabiliza por perda de dados, containers, imagens, modelos de IA ou ambientes WSL.

---

Feito por [Rodrigo Reis (RodReis)](https://github.com/RodReis).
