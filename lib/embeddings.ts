// /lib/embeddings.ts — Shared 768-dim embedding helper matching pgvector vector(768)
import { GoogleGenerativeAI } from '@google/generative-ai';

export async function embedText768(text: string): Promise<number[]> {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  const model = genAI.getGenerativeModel({ model: 'gemini-embedding-2' });
  const { embedding } = await model.embedContent({
    content: { role: 'user', parts: [{ text }] },
    outputDimensionality: 768,
  } as never);
  return embedding.values;
}
