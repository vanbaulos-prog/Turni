/** Coordinates state-changing operations that share the same in-memory state. */
export function createOperationCoordinator(onBusyChange = () => {}) {
  let busy = false;

  return {
    get busy() {
      return busy;
    },

    async run(operation) {
      if (busy) return { started: false };

      busy = true;
      try {
        onBusyChange(true);
        return { started: true, result: await operation() };
      } finally {
        busy = false;
        onBusyChange(false);
      }
    }
  };
}
