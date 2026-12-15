import type { DevtoolsFactory } from "@tryabby/devtools";
import { mount } from "@vue/test-utils";
import { createAbby } from "../src";

describe("withDevtools", () => {
  const createFactory = () => {
    const destroy = vi.fn();
    const create = vi.fn(() => destroy);
    return {
      factory: { create } as unknown as DevtoolsFactory,
      create,
      destroy,
    };
  };

  it("doesn't mount the devtools outside of development", () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    const { withDevtools } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
    });
    const { factory, create } = createFactory();

    const wrapper = mount(withDevtools(factory, {}));
    expect(create).not.toHaveBeenCalled();
    wrapper.unmount();
    process.env.NODE_ENV = env;
  });

  it("mounts and destroys the devtools when forced", () => {
    const { withDevtools, __abby__ } = createAbby({
      environments: [""],
      currentEnvironment: "",
      projectId: "123",
    });
    const { factory, create, destroy } = createFactory();

    const wrapper = mount(
      withDevtools(factory, { dangerouslyForceShow: true })
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ abby: __abby__ })
    );
    wrapper.unmount();
    expect(destroy).toHaveBeenCalled();
  });
});
