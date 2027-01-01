import { act, fireEvent, render, screen } from '@testing-library/react';
import { MultiDirectedGraph } from 'graphology';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EdgeAttributes, GraphAttributes, NodeAttributes } from '../../constants/constants';
import { defaultMasterTransform } from '../../constants/master';
import { MiscNodeType } from '../../constants/nodes';

const toastMock = vi.fn();

vi.mock('@chakra-ui/react', () => ({
    Button: ({ children, onClick, isDisabled, width }: any) => (
        <button onClick={onClick} disabled={isDisabled} data-width={width}>
            {children}
        </button>
    ),
    CloseButton: ({ onClick }: any) => <button aria-label="close-clip" onClick={onClick} />,
    Flex: ({ children, direction, width }: any) => (
        <div data-testid="flex" data-direction={direction} data-width={width}>
            {children}
        </div>
    ),
    Modal: ({ isOpen, children }: React.PropsWithChildren<{ isOpen: boolean }>) =>
        isOpen ? <div>{children}</div> : null,
    ModalBody: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalCloseButton: () => <button />,
    ModalContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalFooter: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalHeader: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    ModalOverlay: () => null,
    Textarea: ({ value, onChange, hidden }: any) => (hidden ? null : <textarea value={value} onChange={onChange} />),
    useToast: () => toastMock,
}));

vi.mock('@railmapgen/rmg-components', () => ({
    RmgAppClip: ({ isOpen, children }: React.PropsWithChildren<{ isOpen: boolean }>) =>
        isOpen ? <div data-testid="app-clip">{children}</div> : null,
    RmgAutoComplete: ({ data, onChange }: { data: any[]; onChange: (item: any) => void }) => (
        <div data-testid="auto-complete">
            {data.map(item => (
                <button key={item.id} onClick={() => onChange(item)}>
                    {item.value}
                </button>
            ))}
        </div>
    ),
    RmgLabel: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    RmgLineBadge: ({ name }: { name: string }) => <span>{name}</span>,
}));

vi.mock('react-i18next', async () => {
    const actual = await vi.importActual('react-i18next');
    return {
        ...actual,
        useTranslation: () => ({ t: (key: string) => key }),
    };
});

class MockBroadcastChannel {
    static instances = new Set<MockBroadcastChannel>();
    name: string;
    listeners = new Set<(e: MessageEvent) => void>();

    constructor(name: string) {
        this.name = name;
        MockBroadcastChannel.instances.add(this);
    }

    addEventListener(_type: string, listener: (e: MessageEvent) => void) {
        this.listeners.add(listener);
    }

    removeEventListener(_type: string, listener: (e: MessageEvent) => void) {
        this.listeners.delete(listener);
    }

    postMessage(data: unknown) {
        for (const instance of MockBroadcastChannel.instances) {
            if (instance !== this && instance.name === this.name) {
                instance.listeners.forEach(listener => listener({ data } as MessageEvent));
            }
        }
    }

    close() {
        MockBroadcastChannel.instances.delete(this);
        this.listeners.clear();
    }
}

describe('MasterImport component behavior', () => {
    beforeEach(() => {
        MockBroadcastChannel.instances.clear();
        vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
        toastMock.mockReset();

        const graph = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
        graph.addNode('misc_node_existing', {
            x: 0,
            y: 0,
            zIndex: 0,
            visible: true,
            type: MiscNodeType.Master,
            [MiscNodeType.Master]: {
                randomId: 'existing_id',
                label: 'Existing Style',
                version: 4,
                transform: defaultMasterTransform,
                nodeType: 'MiscNode',
                svgs: [],
                components: [],
            },
        });
        window.graph = graph;
    });

    it('delivers BroadcastChannel updates to the latest onSubmit callback across node switches (#1258) and unmounts iframe on close (#1416/#1556)', async () => {
        const { MasterImport } = await import('./master-import');
        const submitNodeA = vi.fn();
        const submitNodeB = vi.fn();
        const onClose = vi.fn();

        const { rerender, container } = render(<MasterImport isOpen={true} onClose={onClose} onSubmit={submitNodeA} />);

        // Switch selected node without closing MasterImport
        rerender(<MasterImport isOpen={true} onClose={onClose} onSubmit={submitNodeB} />);

        // Also select an existing style first to ensure channel payload is not hijacked by selectedParam
        fireEvent.click(screen.getByText('Existing Style'));

        // Open RMP Designer app clip
        fireEvent.click(screen.getByText('RMP Designer'));
        const iframe = container.querySelector('iframe');
        expect(iframe).not.toBeNull();
        const src = iframe!.getAttribute('src')!;
        expect(src).toContain('/rmp-designer/?requestId=');
        const requestId = new URL(src, 'http://localhost').searchParams.get('requestId');

        const sender = new MockBroadcastChannel('RMP_MASTER_CHANNEL');

        // Mismatched requestId is ignored
        act(() => {
            sender.postMessage({
                event: 'MASTER_POST',
                requestId: 'wrong_request_id',
                data: JSON.stringify({ id: 'wrong_tpl', version: 4, type: 'MiscNode', svgs: [], components: [] }),
            });
        });
        expect(submitNodeB).not.toHaveBeenCalled();

        // Matching requestId invokes submitNodeB (NOT submitNodeA) with designer payload
        act(() => {
            sender.postMessage({
                event: 'MASTER_POST',
                requestId,
                data: JSON.stringify({
                    id: 'designer_tpl',
                    label: 'From Designer',
                    version: 4,
                    type: 'MiscNode',
                    svgs: [],
                    components: [],
                }),
            });
        });

        expect(submitNodeA).not.toHaveBeenCalled();
        expect(submitNodeB).toHaveBeenCalledTimes(1);
        expect(submitNodeB.mock.calls[0][0].randomId).toBe('designer_tpl');
        expect(onClose).toHaveBeenCalledTimes(1);

        // Closing modal unmounts iframe so reopening loads fresh localStorage state
        rerender(<MasterImport isOpen={false} onClose={onClose} onSubmit={submitNodeB} />);
        expect(container.querySelector('iframe')).toBeNull();
        sender.close();
    });

    it('renders the three Import new style buttons stacked one per row', async () => {
        const { MasterImport } = await import('./master-import');
        render(<MasterImport isOpen={true} onClose={vi.fn()} onSubmit={vi.fn()} />);

        const flex = screen.getByTestId('flex');
        expect(flex.getAttribute('data-direction')).toBe('column');
        expect(flex.getAttribute('data-width')).toBe('100%');

        const buttons = Array.from(flex.querySelectorAll('button'));
        expect(buttons.map(button => button.textContent)).toEqual([
            'RMP Designer',
            'RMP Gallery',
            'header.settings.procedures.masterManager.importParam',
        ]);
        expect(buttons.every(button => button.getAttribute('data-width') === '100%')).toBe(true);
    });
});
