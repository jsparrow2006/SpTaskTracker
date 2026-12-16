import { describe, expect, it } from 'vitest';
import {
  ALL_CAPABILITIES,
  GRANTABLE_MEMBER_CAPABILITIES,
  MEMBER_DEFAULT_CAPABILITIES,
  can,
  canAssignRole,
  canRemoveMember,
  isCapability,
  isProjectRole,
  type Capability,
} from './permissions.js';

describe('project permissions', () => {
  it('owner and admin have all capabilities except project.delete for admin', () => {
    for (const capability of ALL_CAPABILITIES) {
      expect(can('owner', capability)).toBe(true);
      expect(can('admin', capability)).toBe(capability !== 'project.delete');
    }
  });

  it('viewer can do nothing mutating', () => {
    expect(can('viewer', 'task.create')).toBe(false);
    expect(can('viewer', 'task.edit')).toBe(false);
    expect(can('viewer', 'doc.delete')).toBe(false);
  });

  it('member has default capabilities without grants', () => {
    for (const capability of MEMBER_DEFAULT_CAPABILITIES) {
      expect(can('member', capability)).toBe(true);
    }
  });

  it('member needs an explicit grant to delete', () => {
    expect(can('member', 'task.delete')).toBe(false);
    expect(can('member', 'doc.delete')).toBe(false);

    expect(can('member', 'task.delete', ['task.delete'])).toBe(true);
    expect(can('member', 'doc.delete', ['doc.delete'])).toBe(true);
    expect(can('member', 'task.delete', ['doc.delete'])).toBe(false);
  });

  it('grants are ignored for non-member roles', () => {
    for (const role of ['owner', 'admin', 'viewer'] as const) {
      for (const capability of GRANTABLE_MEMBER_CAPABILITIES) {
        expect(can(role, capability, [capability])).toBe(role !== 'viewer');
      }
    }
  });

  it('grants outside the grantable set never grant member rights', () => {
    const forged: Capability = 'project.delete';
    expect(can('member', forged, [forged])).toBe(false);
  });

  it('narrows unknown strings', () => {
    expect(isProjectRole('owner')).toBe(true);
    expect(isProjectRole('root')).toBe(false);
    expect(isCapability('task.delete')).toBe(true);
    expect(isCapability('task.nope')).toBe(false);
  });

  it('role assignment follows the hierarchy', () => {
    expect(canAssignRole('owner', 'admin')).toBe(true);
    expect(canAssignRole('owner', 'member')).toBe(true);
    expect(canAssignRole('owner', 'viewer')).toBe(true);
    expect(canAssignRole('owner', 'owner')).toBe(false);

    expect(canAssignRole('admin', 'member')).toBe(true);
    expect(canAssignRole('admin', 'viewer')).toBe(true);
    expect(canAssignRole('admin', 'admin')).toBe(false);
    expect(canAssignRole('admin', 'owner')).toBe(false);

    expect(canAssignRole('member', 'viewer')).toBe(false);
    expect(canAssignRole('viewer', 'member')).toBe(false);
  });

  it('member removal follows the same hierarchy', () => {
    expect(canRemoveMember('owner', 'admin')).toBe(true);
    expect(canRemoveMember('owner', 'owner')).toBe(false);
    expect(canRemoveMember('admin', 'member')).toBe(true);
    expect(canRemoveMember('admin', 'admin')).toBe(false);
    expect(canRemoveMember('member', 'viewer')).toBe(false);
  });
});
