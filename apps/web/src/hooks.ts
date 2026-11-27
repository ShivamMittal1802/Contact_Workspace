import { useCallback, useEffect, useState } from 'react';
import { request } from './api';

/** Each request owns an AbortController so late responses cannot replace newer results. */
export function useResource<T>(path: string) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; data?: T; error?: Error; loading: boolean }>({
    key: path,
    loading: true,
  });
  useEffect(() => {
    const controller = new AbortController();
    setState({ key: path, loading: true });
    void request<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setState({ key: path, data, loading: false });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setState({ key: path, error, loading: false });
      });
    return () => controller.abort();
  }, [path, revision]);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return {
    ...(state.key === path ? state : { loading: true, data: undefined, error: undefined }),
    reload,
  };
}
