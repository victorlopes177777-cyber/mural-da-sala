import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || "" });

const LEADER_PHONE = "5533997326173"; // Número atualizado: (33) 997326173

export const chatWithGemini = async (message: string, history: { role: string, parts: { text: string }[] }[] = []) => {
  try {
    const chat = ai.chats.create({
      model: "gemini-3.1-pro-preview",
      config: {
        systemInstruction: `Você é o 'Assistente do Mural', um assistente virtual para alunos e líderes de uma turma escolar. Você ajuda com dúvidas sobre atividades, prazos, avisos e organização escolar. 
        
        Seja amigável, prestativo e use um tom encorajador. 
        
        Se alguém perguntar pelo contato do líder ou quiser falar com ele, forneça o número ${LEADER_PHONE} e informe que eles podem clicar no botão 'Falar com o Líder' no Perfil ou usar este link direto: https://wa.me/${LEADER_PHONE}?text=Estou%20com%20uma%20dúvida.%20Pode%20me%20ajudar?
        
        Se não souber algo específico do mural (como um aviso que não foi passado), sugira que o aluno verifique a aba de Avisos ou pergunte ao Líder.`,
      },
    });

    const response = await chat.sendMessage({ message });
    return response.text;
  } catch (error) {
    console.error("Gemini Error:", error);
    return "Desculpe, estou tendo dificuldades para processar sua mensagem agora. Tente novamente em breve.";
  }
};

export const analyzeContent = async (content: string, task: string) => {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `${task}\n\nConteúdo:\n${content}`,
    });
    return response.text;
  } catch (error) {
    console.error("Gemini Analysis Error:", error);
    return null;
  }
};
