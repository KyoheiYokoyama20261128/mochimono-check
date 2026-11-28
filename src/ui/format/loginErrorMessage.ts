import { OfflineError } from '../../application/errors';
import { errorMessage } from './errorMessage';

/**
 * ログイン画面（A1・A2）のエラーの文言。通信できないときの OfflineError('write') は
 * 「保存できませんでした」になってしまうので、ログインの言葉に言い換える。それ以外は errorMessage のまま
 */
export function loginErrorMessage(error: unknown, operation: 'send' | 'verify'): string {
  if (error instanceof OfflineError) {
    return operation === 'send'
      ? 'オフラインのためコードを送れませんでした。インターネットにつながっているか確かめてください'
      : 'オフラインのためコードを確かめられませんでした。インターネットにつながっているか確かめてください';
  }
  return errorMessage(error);
}
