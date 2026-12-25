import { getReadyRpcClient } from '../../state/use-workbench-data.ts';
import { theApp } from './the-app.ts';

/**
 * `import … from 'fairuz/app'`: the way past the API. It is what the app itself uses, so it can
 * change with any update. Not without the app's own types either, which are no promise.
 */
export const fairuzApp = {
  __esModule: true,
  server: new Proxy(
    {},
    {
      get: (_, name: string) => {
        const client = getReadyRpcClient() as unknown as Record<string, unknown>;
        const call = client[name];
        return typeof call === 'function' ? (call.bind(client) as unknown) : call;
      },
    },
  ),
  /** Asked for each time: it is there before anything of the app runs, but not in every test. */
  get shell() {
    return globalThis.window?.fairuz;
  },
  navigate: (to: object) => theApp().router.navigate(to as never),
  refresh: () => theApp().queryClient.invalidateQueries(),
};
