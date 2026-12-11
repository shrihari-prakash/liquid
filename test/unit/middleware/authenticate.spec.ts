import { expect } from "chai";
import sinon from "sinon";

import UserModel from "../../../src/model/mongo/user.js";
import { AuthenticateSessionOrDelegated } from "../../../src/service/api/middleware/authenticate.js";
import { OAuthServer } from "../../../src/singleton/oauth-server.js";

describe("AuthenticateSessionOrDelegated Middleware", () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  function createMockRes() {
    const res: any = {
      locals: {},
      status: sinon.stub(),
      json: sinon.stub(),
    };
    res.status.returns(res);
    res.json.returns(res);
    return res;
  }

  it("should authenticate via active Express session when no Authorization header is present", async () => {
    const mockUser = {
      _id: "user-1",
      username: "john_doe",
      isActive: true,
      isDeleted: false,
      isBanned: false,
      globalLogoutAt: null,
    };
    sandbox.stub(UserModel, "findById").returns({ lean: sandbox.stub().resolves(mockUser) } as any);

    const req: any = {
      headers: {},
      session: {
        user: { _id: "user-1" },
        loggedInAt: new Date().toISOString(),
      },
    };
    const res = createMockRes();
    const next = sinon.stub();

    await AuthenticateSessionOrDelegated(req, res, next);

    expect(next).to.have.been.calledOnce;
    expect(res.locals.authMethod).to.equal("session");
    expect(res.locals.user).to.deep.equal(mockUser);
  });

  it("should reject unauthenticated requests with neither session nor Authorization header", async () => {
    const req: any = { headers: {}, session: {} };
    const res = createMockRes();
    const next = sinon.stub();

    await AuthenticateSessionOrDelegated(req, res, next);

    expect(next).to.not.have.been.called;
    expect(res.status).to.have.been.calledWith(401);
  });

  it("should authenticate via OAuth Bearer token when Authorization header is present", async () => {
    const mockToken = {
      user: { _id: "user-1", isBanned: false },
      client: { id: "client-1", scope: ["*"] },
      scope: ["delegated:all"],
    };
    sandbox.stub(OAuthServer.server, "authenticate").resolves(mockToken as any);

    const req: any = {
      headers: { authorization: "Bearer test_token" },
      method: "POST",
      query: {},
      body: {},
    };
    const res = createMockRes();
    const next = sinon.stub();

    await AuthenticateSessionOrDelegated(req, res, next);

    expect(next).to.have.been.calledOnce;
    expect(res.locals.authMethod).to.equal("oauth");
    expect(res.locals.oauth).to.deep.equal({ token: mockToken });
  });
});
