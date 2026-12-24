import { useState, useCallback } from "react";
import { wordChainReply } from "../agent/games/word-chain";
import { dueumAlternative, isPlayableWord, matchesStartChar, roParticle } from "../lib/hangul";
import type { CatEmotion } from "../agent/types";

export type WordChainPhase = "idle" | "user_turn" | "cat_turn" | "done";

export type WordChainResult =
  | { type: "invalid_word"; error: string }
  | { type: "invalid_start"; error: string }
  | { type: "duplicate"; error: string }
  | { type: "cat_word"; catWord: string }
  | { type: "cat_failed"; neededChar: string }
  | { type: "error" };

export interface WordChainGame {
  phase: WordChainPhase;
  lastChar: string;
  usedWords: string[];
  turnCount: number;
  currentWord: string;
  startGame: () => Promise<string | null>;
  /**
   * 네코가 이미 꺼낸 첫 낱말로 게임을 연다(산책 선물 — lib/wordchainOffer). 모델을 안 부른다. 같은 차례에 이어 submitWord 하려면
   * 돌려준 base 를 넘긴다(상태는 다음 그리기에 바뀐다)
   */
  continueFrom: (first: string) => { lastChar: string; usedWords: string[] };
  submitWord: (word: string, base?: { lastChar: string; usedWords: string[] }) => Promise<WordChainResult>;
  reset: () => void;
  endGame: () => void;
  disputeContext: () => string;
}

// 두음법칙 판정은 lib/hangul 이 혼자 안다. 예전에는 이 파일 안에 규칙이 세 벌
// (canonicalChosung · matchesStartChar · dueumHint) 있었고 서로 어긋나 있었다.

/** 이어받을 글자 안내. 두음법칙으로 바꿔 쓸 수 있으면 같이 알려준다. */
function startCharHint(lastChar: string): string {
  const alt = dueumAlternative(lastChar);
  return alt ? `"${lastChar}" (두음법칙: "${alt}"도 가능)` : `"${lastChar}"`;
}

export function useWordChainGame(
  onEmotionChange: (emotion: CatEmotion, durationMs?: number) => void
): WordChainGame {
  const [phase, setPhase] = useState<WordChainPhase>("idle");
  const [lastCharNow, setLastChar] = useState("");
  const [usedNow, setUsedWords] = useState<string[]>([]);
  const [turnCount, setTurnCount] = useState(0);
  const [currentWord, setCurrentWord] = useState("");

  const startGame = useCallback(async (): Promise<string | null> => {
    setPhase("cat_turn");
    onEmotionChange("working", 20000);
    try {
      const word = await wordChainReply("", []);
      if (!word) throw new Error("empty");
      const char = word[word.length - 1];
      setCurrentWord(word);
      setLastChar(char);
      setUsedWords([word]);
      setTurnCount(1);
      setPhase("user_turn");
      onEmotionChange("curious", 60000);
      return word;
    } catch {
      setPhase("idle");
      return null;
    }
  }, [onEmotionChange]);

  const continueFrom = useCallback((first: string) => {
    const char = first[first.length - 1];
    setCurrentWord(first);
    setLastChar(char);
    setUsedWords([first]);
    setTurnCount(1);
    setPhase("user_turn");
    onEmotionChange("curious", 60000);
    return { lastChar: char, usedWords: [first] };
  }, [onEmotionChange]);

  const submitWord = useCallback(async (word: string, base?: { lastChar: string; usedWords: string[] }): Promise<WordChainResult> => {
    const cleaned = word.trim();
    const lastChar = base?.lastChar ?? lastCharNow, usedWords = base?.usedWords ?? usedNow;

    if (!isPlayableWord(cleaned)) {
      return {
        type: "invalid_word",
        error: [...cleaned].length < 2
          ? "두 글자 이상인 한글 단어를 입력해줘!"
          : "한글 단어만 낼 수 있어!",
      };
    }
    if (lastChar && !matchesStartChar(cleaned, lastChar)) {
      return {
        type: "invalid_start",
        error: `${startCharHint(lastChar)}${roParticle(lastChar)} 시작하는 단어를 입력해줘!`,
      };
    }
    if (usedWords.includes(cleaned)) {
      return { type: "duplicate", error: `"${cleaned}"는 이미 나온 단어야!` };
    }

    const newUsed = [...usedWords, cleaned];
    const userLastChar = cleaned[cleaned.length - 1];
    setUsedWords(newUsed);
    setCurrentWord(cleaned);
    setTurnCount(t => t + 1);
    setPhase("cat_turn");
    onEmotionChange("working", 15000);

    try {
      const catWord = await wordChainReply(userLastChar, newUsed);
      if (!catWord || !matchesStartChar(catWord, userLastChar) || newUsed.includes(catWord)) {
        setPhase("done");
        onEmotionChange("sad", 8000);
        return { type: "cat_failed", neededChar: userLastChar };
      }
      const catLastChar = catWord[catWord.length - 1];
      setUsedWords([...newUsed, catWord]);
      setCurrentWord(catWord);
      setLastChar(catLastChar);
      setTurnCount(t => t + 1);
      setPhase("user_turn");
      onEmotionChange("happy", 4000);
      return { type: "cat_word", catWord };
    } catch {
      setPhase("done");
      return { type: "error" };
    }
  }, [lastCharNow, usedNow, onEmotionChange]);

  const reset = useCallback(() => {
    setPhase("idle");
    setLastChar("");
    setUsedWords([]);
    setTurnCount(0);
    setCurrentWord("");
  }, []);

  const endGame = useCallback(() => {
    setPhase("done");
  }, []);

  const disputeContext = useCallback((): string => {
    return `[끝말잇기 게임 중 | 지금까지 나온 단어: ${usedNow.join(" → ")} | 마지막 단어: "${currentWord}"] 유저가 방금 나온 단어 "${currentWord}"에 이의를 제기했어. web.search 로 국어사전에 실린 말인지 확인하고, 그 결과로 game.judge 를 불러 판정해. 판정은 검색 결과에 근거해야 해 — 뜻풀이를 찾았으면 있는 말, 못 찾았으면 없는 말. 판정한 뒤엔 무엇을 찾았는지 한두 문장으로 말해. 검색 결과에 없는 뜻이나 출처를 지어내지 마.`;
  }, [usedNow, currentWord]);

  return { phase, lastChar: lastCharNow, usedWords: usedNow, turnCount, currentWord, startGame, continueFrom, submitWord, reset, endGame, disputeContext };
}
