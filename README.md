# Demo de RAG no navegador

Chatbot que responde perguntas só com o conteúdo de documentos (PDF) e mostra a fonte de cada frase (documento, seção e página). Roda 100% no navegador, sem servidor e sem chave de API.

No ar (com a base de e-books de estoicismo): https://demo-rag-documentos.vercel.app

> Neste repositório, `public/index.json` é uma **base de exemplo** com 7 trechos curtos de textos clássicos em domínio público (Marco Aurélio, Epicteto, Sêneca; tradução livre minha). Nesse exemplo, o campo "página" guarda o livro/capítulo/carta. Para usar seus PDFs, gere o índice com `ingest.py`.

## Como funciona

1. **Ingestão (Python, `ingest.py`):** lê cada PDF página por página (pypdf), remove cabeçalhos repetidos, números de página, hifenização e títulos com letras espaçadas.
2. **Chunking:** trechos de ~650 caracteres com 120 de sobreposição; cada trecho guarda documento, página e seção.
3. **Índice:** um JSON estático. Há um teto (`SHARE`) de quanto do texto de cada PDF vai para o índice público, porque os e-books originais são pagos.
4. **Recuperação (navegador):** BM25 com MiniSearch, sem acento, sem stopwords, busca aproximada e uma lista pequena de sinônimos.
5. **Resposta extrativa:** escolhe as 1–2 frases que mais cobrem a pergunta nos 2–3 melhores trechos e cita a fonte. Se nada passa do limite de relevância, diz que não encontrou em vez de inventar.

## Stack

Python 3 + pypdf · HTML/CSS/JS sem framework · MiniSearch · Vercel (hospedagem estática)

## Como rodar

```bash
# ver a demo com a base de exemplo
cd public && python -m http.server 8000      # abra http://localhost:8000

# gerar o índice com seus PDFs
pip install -r requirements.txt
cp livros.example.json livros.json            # liste seus PDFs
python ingest.py                              # grava public/index.json
```

## Decisões técnicas e o que aprendi

- Comecei pela **recuperação** e pela **citação da fonte**, que é o que dá confiança numa resposta de RAG.
- Resposta extrativa mantém a demo grátis e sem chave exposta no navegador. O passo seguinte seria um LLM escrever a resposta a partir dos mesmos trechos.
- A limpeza do PDF (cabeçalhos, hifenização, letras espaçadas) deu mais ganho de qualidade que ajustar o ranking.
- Todo texto que vai para a tela passa por escape de HTML.
