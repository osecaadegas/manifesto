import WorkOrderForm from "@/features/work-orders/components/WorkOrderForm";

export default function NewWorkOrderPage() {
  return (
    <div className="p-4 md:p-8 max-w-xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">Nova ordem de trabalho</h1>
      <div className="bg-white rounded-2xl p-6 shadow">
        <WorkOrderForm />
      </div>
    </div>
  );
}
