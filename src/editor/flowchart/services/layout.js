import { LayoutService as WorkerLayoutService } from '../../shared/services/layout.js';
import { createFlowchartModel } from '../../../lib/flowchart/model.js';
import { geometryKey } from '../geometry-key.js';
import { createLayoutWorker } from './worker-factory.js';

export class LayoutService extends WorkerLayoutService {
  constructor(onResult) {
    super(onResult, {
      createWorker: createLayoutWorker,
      createRequest: (document, options, revision) => {
        this.pendingKey = options.key;
        return { document, revision };
      },
    });
    this.onResult = (reply) => {
      this.completedKey = reply.layout ? this.pendingKey : undefined;
      onResult(reply);
    };
  }

  request(document) {
    let key;
    try {
      key = geometryKey(createFlowchartModel(document));
    } catch {
      // Scheduling hint only. The Worker validates independently and reports errors.
    }
    super.request(document, { key });
  }

  requestDelay({ key } = {}) {
    // Shared invalidation discards a busy Worker before consulting this hint.
    return this.worker && key !== undefined && key === this.completedKey ? 0 : this.debounceMs;
  }
}
