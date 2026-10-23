import { expect, it, vi } from "vitest";
import { enforceAccountRate, limitIncomingRequest, type RequestLimits } from "../src/rate-limit.ts";
const createLimits = () => ({
 API_RATE_LIMITER:{limit:vi.fn(async()=>({success:true}))},
 EXPORT_RATE_LIMITER:{limit:vi.fn(async()=>({success:true}))},
 WRITE_RATE_LIMITER:{limit:vi.fn(async()=>({success:true}))},
 AUTH_RATE_LIMITER:{limit:vi.fn(async()=>({success:true}))},
});
it("blocks unauthenticated API/MCP abuse before database/body work",async()=>{
 const env=createLimits();env.API_RATE_LIMITER.limit.mockResolvedValue({success:false});
 for(const path of ['/mcp','/api/diagrams','/auth/google']) {
  const response=await limitIncomingRequest(new Request(`https://diagrams.test${path}`,{headers:{'CF-Connecting-IP':'192.0.2.1','X-Forwarded-For':'spoof'}}),env);
  expect(response?.status).toBe(429);expect(response?.headers.get('retry-after')).toBe('60');
 }
 expect(env.API_RATE_LIMITER.limit).toHaveBeenCalledWith({key:'http:192.0.2.1'});
});
it("counts account writes across workspaces and tokens with one identity",async()=>{
 const env=createLimits();env.WRITE_RATE_LIMITER.limit.mockResolvedValue({success:false});
 for(const path of ['/api/diagrams?space=t:one','/api/teams','/mcp']) {
  await expect(enforceAccountRate(new Request(`https://diagrams.test${path}`,{method:'POST'}),env,'actor')).rejects.toMatchObject({status:429,retryAfter:60});
 }
 expect(env.WRITE_RATE_LIMITER.limit).toHaveBeenCalledTimes(3);
 expect(env.WRITE_RATE_LIMITER.limit).toHaveBeenCalledWith({key:'account:actor'});
});
it("keeps reads separate and applies sign-in burst limits",async()=>{
 const env=createLimits();env.AUTH_RATE_LIMITER.limit.mockResolvedValue({success:false});
 expect((await limitIncomingRequest(new Request('https://diagrams.test/auth/google'),env))?.status).toBe(429);
 await enforceAccountRate(new Request('https://diagrams.test/api/account'),env,'reader');
 expect(env.API_RATE_LIMITER.limit).toHaveBeenCalledWith({key:'account:reader'});
 expect(env.WRITE_RATE_LIMITER.limit).not.toHaveBeenCalled();
});
