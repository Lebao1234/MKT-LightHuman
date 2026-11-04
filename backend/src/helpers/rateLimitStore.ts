import { MemoryStore, type Options, type Store, type ClientRateLimitInfo } from 'express-rate-limit';
import { getSharedRedis } from '../config/redis';

/**
 * Store cho express-rate-limit: đếm ở Redis khi có, ngược lại đếm trong bộ nhớ.
 *
 * MemoryStore mặc định giữ bộ đếm riêng trong từng tiến trình. Chạy N instance
 * (Render tự co giãn) thì mỗi IP được thử sai mật khẩu N lần nhiều hơn mức đặt
 * ra, và hạn mức API cũng nhân N. Khi REDIS_URL được cấu hình, mọi instance
 * dùng chung một bộ đếm. Redis chưa sẵn sàng / rớt kết nối thì tự quay về bộ
 * nhớ — không bao giờ chặn request chỉ vì hạ tầng phụ trợ trục trặc.
 *
 * Không thêm thư viện rate-limit-redis: chỉ cần một script Lua 4 dòng.
 */

// INCR, đặt hạn ở lần đầu, trả về [số lần, ms còn lại] — nguyên tử trong Redis
const INCR_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
return { hits, ttl }
`;

export class HybridRateLimitStore implements Store {
  /** Tên riêng cho mỗi limiter, để hai limiter không đếm chung một khoá */
  prefix: string;
  localKeys = false;
  private windowMs = 60_000;
  private memory = new MemoryStore();

  constructor(name: string) {
    this.prefix = `rl:${name}:`;
  }

  init(options: Options) {
    this.windowMs = options.windowMs;
    this.memory.init(options);
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const redis = getSharedRedis();
    if (redis) {
      try {
        const reply = (await redis.eval(INCR_SCRIPT, {
          keys: [this.prefix + key],
          arguments: [String(this.windowMs)],
        })) as [number, number];
        const [totalHits, ttl] = reply.map(Number);
        return { totalHits, resetTime: new Date(Date.now() + (ttl > 0 ? ttl : this.windowMs)) };
      } catch (err) {
        console.error('Rate limit: Redis lỗi, tạm đếm trong bộ nhớ.', err);
      }
    }
    return this.memory.increment(key);
  }

  async decrement(key: string): Promise<void> {
    const redis = getSharedRedis();
    if (redis) {
      try {
        await redis.decr(this.prefix + key);
        return;
      } catch {
        /* rơi về bộ nhớ */
      }
    }
    await this.memory.decrement(key);
  }

  async resetKey(key: string): Promise<void> {
    const redis = getSharedRedis();
    if (redis) {
      try {
        await redis.del(this.prefix + key);
      } catch {
        /* bỏ qua */
      }
    }
    await this.memory.resetKey(key);
  }

  shutdown() {
    this.memory.shutdown();
  }
}
