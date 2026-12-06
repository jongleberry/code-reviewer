# feat: move order processing onto an event bus

Orders no longer call billing and shipping directly. `placeOrder` publishes `order.placed` on a new
in-process bus, and billing and shipping subscribe to it.
